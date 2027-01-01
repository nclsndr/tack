import { agentText, bareSkillText, hookText, writeUnder } from "#test/support/source-tree.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { setChoice } from "#test/support/snapshot-helpers.ts";
import { mutateStateFixture, stateOptionsAt } from "#test/support/state-fixture.ts";
import { generatedSkillAddress } from "../../domain/generated/generated-skill.ts";
import { initializeState, readState, type StateOptions } from "../../services/state-store.ts";
import { attachDocs } from "@tackup/extension-docs/docs";
import { registerSource } from "../sources/source.ts";
import { runStatus, statusPartialCauses } from "../status/status.ts";
import { enableAdapters } from "./adapter.test-support.ts";
import { runSyncCommand } from "./sync-command.ts";

const handbookYaml = (body?: string) =>
  [
    "version: 1",
    "name: team-handbook",
    "description: The team handbook - deploy skills and runbooks.",
    "maintainers: [platform-team]",
    ...(body === undefined
      ? []
      : [
          "guidance:",
          "  - when: Before you edit any skill or runbook of this source.",
          `    body: ${JSON.stringify(body)}`,
        ]),
    "skills: [{ path: skills }]",
    "docs: [{ name: runbooks, path: runbooks }]",
    "",
  ].join("\n");

const guidanceName = "team-handbook-guidance-tk";

/**
 * A home, a project `shop` and the sources it can link: a handbook with guidance, a kit and a
 * docs-only wiki without any.
 */
const fixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "tack-guidance-" }));
  const home = path.join(root, "home");
  const project = path.join(root, "shop");
  const handbook = path.join(root, "handbook");
  const kit = path.join(root, "kit");
  const wiki = path.join(root, "wiki");
  for (const folder of [home, project, path.join(root, "git"), path.join(root, "blog-git")])
    yield* fs.makeDirectory(folder);
  const writeHandbook = writeUnder(handbook);
  yield* writeHandbook("tack.yaml", handbookYaml("Branch first."));
  yield* writeHandbook("skills/deploy/SKILL.md", bareSkillText("deploy"));
  yield* writeHandbook("runbooks/deploy.md", "# Deploy\n");
  yield* writeUnder(kit)("tack.yaml", "version: 1\nname: kit\nskills: [{ path: skills }]\n");
  yield* writeUnder(kit)("skills/lint/SKILL.md", bareSkillText("lint"));
  yield* writeUnder(wiki)("tack.yaml", "version: 1\nname: wiki\ndocs: [{ name: wiki, path: . }]\n");
  yield* writeUnder(wiki)("start.md", "# Start\n");
  const options: StateOptions = stateOptionsAt(path.join(root, "state"), home);
  yield* initializeState(options);
  yield* mutateStateFixture(options, (state) => ({
    ...state,
    data: {
      ...state.data,
      enabledExtensions: ["docs"],
      projects: [
        { name: "shop", gitCommonDirectory: path.join(root, "git"), roots: [project] },
        { name: "blog", gitCommonDirectory: path.join(root, "blog-git"), roots: [home] },
      ],
    },
  }));
  for (const sourcePath of [handbook, kit, wiki]) yield* registerSource(options, { sourcePath });
  yield* enableAdapters(options, ["claude"]);
  const shop = { _tag: "project", projectName: "shop" } as const;
  const sync = (apply: boolean, source?: string) =>
    runSyncCommand(options, {
      apply,
      cwd: project,
      noDocs: false,
      selector: shop,
      ...(source === undefined ? {} : { source }),
    });
  const status = () => runStatus(options, { cwd: project, selector: shop });
  const generated = path.join(root, "state", "generated");
  const skillFile = path.join(generated, "projects", "shop", guidanceName, "SKILL.md");
  const link = path.join(project, ".claude", "skills", guidanceName);
  const syncUser = () =>
    runSyncCommand(options, {
      apply: true,
      cwd: home,
      noDocs: true,
      selector: { _tag: "user" },
    });
  const userSkillFile = path.join(home, ".claude", "skills", guidanceName, "SKILL.md");
  const resourcesLink = path.join(home, ".claude", "skills", "tack-user-resources");
  return {
    fs,
    path,
    root,
    home,
    project,
    handbook,
    kit,
    wiki,
    options,
    sync,
    syncUser,
    status,
    generated,
    skillFile,
    link,
    userSkillFile,
    resourcesLink,
  };
});

it.layer(LiveTestLayer)("the guidance skills", (test) => {
  test.effect(
    "previews, writes and links a guidance skill for each linked source with guidance, and none for one without",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        yield* attachDocs(f.options, { projectName: "shop" }, { reference: "wiki" });

        const preview = yield* f.sync(false);
        expect(preview.plan.generatedSkills).toEqual([
          {
            namespace: { _tag: "project", projectName: "shop" },
            name: guidanceName,
            path: f.skillFile,
            inputs: expect.stringMatching(/^[0-9a-f]{16}$/),
            state: "missing",
          },
        ]);
        expect(yield* f.fs.exists(f.skillFile)).toBe(false);

        yield* f.sync(true);
        const text = yield* f.fs.readFileString(f.skillFile);
        expect(text).toContain(`name: ${guidanceName}`);
        expect(text).toContain("# Guidance of the Tack source team-handbook");
        expect(text).toContain(`- Path: \`${f.handbook}\``);
        expect(text).toContain("> Branch first.");
        expect(text).toContain("`tack source --json` adds each one's `description` and `guidance`");
        expect(text).not.toContain("kit");
        expect(yield* f.fs.realPath(f.link)).toBe(f.path.dirname(f.skillFile));
        // The kit and the wiki declare no guidance, so the project gets no skill of theirs.
        const skills = f.path.join(f.project, ".claude", "skills");
        expect((yield* f.fs.readDirectory(skills)).toSorted()).toEqual([
          "deploy",
          "lint",
          guidanceName,
        ]);

        const report = yield* f.status();
        expect(report.generatedSkills).toMatchObject([{ path: f.skillFile, state: "current" }]);
        expect(
          report.destinations.filter((destination) => destination.destinationPath === f.link),
        ).toMatchObject([{ _tag: "matching" }]);
        expect(statusPartialCauses(report)).toEqual([]);
      }).pipe(Effect.scoped),
  );

  test.effect("keeps the guidance skills of other sources through a sync of one source", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      const lint = f.path.join(f.kit, "skills/lint/SKILL.md");
      yield* f.fs.writeFileString(lint, bareSkillText("lint", { tack: ["activation: opt-in"] }));
      yield* f.sync(true);
      // The kit's skill turns default, so the project links the kit before it holds a kit link.
      yield* f.fs.writeFileString(lint, bareSkillText("lint"));
      const kitOnly = yield* f.sync(true, "kit");
      expect(
        kitOnly.plan.resources?.plan.units.flatMap((unit) =>
          unit.actions.flatMap((action) =>
            action._tag === "link-remove" ? [action.destinationPath] : [],
          ),
        ),
      ).toEqual([]);
      expect(yield* f.fs.realPath(f.link)).toBe(f.path.dirname(f.skillFile));
    }).pipe(Effect.scoped),
  );

  test.effect(
    "gives no skill to the sources of a label they share, and leaves out an unhealthy one",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        for (const [folder, skill] of [
          ["impostor", "format"],
          ["twin", "lint"],
        ]) {
          const source = f.path.join(f.root, folder ?? "");
          yield* writeUnder(source)(
            "tack.yaml",
            [
              "version: 1",
              "name: shared",
              "guidance:",
              "  - when: Always.",
              "    body: Hello.",
              "skills: [{ path: skills }]",
              "",
            ].join("\n"),
          );
          yield* writeUnder(source)(`skills/${skill}/SKILL.md`, bareSkillText(skill ?? ""));
          yield* registerSource(f.options, { sourcePath: source });
        }
        yield* f.fs.writeFileString(f.path.join(f.handbook, "tack.yaml"), "version: 1\nkind: x\n");

        const applied = yield* f.sync(true);
        expect(applied.plan.generatedSkills).toEqual([]);
        expect(
          yield* f.fs.exists(f.path.join(f.project, ".claude", "skills", "shared-guidance-tk")),
        ).toBe(false);
      }).pipe(Effect.scoped),
  );

  test.effect("reports a changed rule as stale until a sync rewrites the skill", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      yield* f.sync(true);
      const before = yield* f.fs.readFileString(f.skillFile);
      yield* f.fs.writeFileString(f.path.join(f.handbook, "tack.yaml"), handbookYaml("Rebase."));

      const stale = yield* f.status();
      expect(stale.generatedSkills).toMatchObject([{ state: "stale" }]);
      expect(statusPartialCauses(stale)).toEqual([
        {
          code: "generated-skill-stale",
          subject: {
            namespace: { _tag: "project", projectName: "shop" },
            name: guidanceName,
            path: f.skillFile,
          },
        },
      ]);
      expect((yield* f.sync(false)).plan.generatedSkills).toMatchObject([{ state: "stale" }]);
      expect(yield* f.fs.readFileString(f.skillFile)).toBe(before);

      yield* f.sync(true);
      expect(yield* f.fs.readFileString(f.skillFile)).toContain("> Rebase.");
      expect((yield* f.status()).generatedSkills).toMatchObject([{ state: "current" }]);
    }).pipe(Effect.scoped),
  );

  test.effect(
    "names every skill of the source in the order of its tack.yaml, and goes stale on a reorder",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        const declaration = (skills: ReadonlyArray<string>) =>
          [
            ...handbookYaml("Branch first.")
              .split("\n")
              .filter((line) => line.startsWith("skills:") === false),
            "skills:",
            ...skills.map((path) => `  - path: ${path}`),
            "agents: [{ path: agents }]",
            "",
          ].join("\n");
        const write = writeUnder(f.handbook);
        yield* write("tack.yaml", declaration(["extra/onboard", "skills"]));
        yield* write("extra/onboard/SKILL.md", bareSkillText("onboard"));
        // An opt-in skill the project does not link is still one of the source's skills.
        yield* write(
          "skills/audit/SKILL.md",
          bareSkillText("audit", { tack: ["activation: opt-in"] }),
        );
        yield* write("agents/reviewer.md", agentText("reviewer"));
        yield* f.sync(true);
        const text = yield* f.fs.readFileString(f.skillFile);
        expect(text).toContain(
          'description: "Tack source team-handbook: skills onboard, audit and deploy. Load this skill before you create or edit a skill or any other file of this source, and before you edit any skill or runbook of this source. The team handbook - deploy skills and runbooks."',
        );
        expect(text).toContain("- Skills: `onboard`, `audit`, `deploy`\n- Agents: `reviewer`\n");

        yield* write("tack.yaml", declaration(["skills", "extra/onboard"]));
        expect((yield* f.status()).generatedSkills).toMatchObject([{ state: "stale" }]);
        yield* f.sync(true);
        expect(yield* f.fs.readFileString(f.skillFile)).toContain(
          "- Skills: `audit`, `deploy`, `onboard`",
        );
      }).pipe(Effect.scoped),
  );

  // The handbook's skill is the project's only generated skill, so a sync of the handbook alone
  // plans a namespace without any.
  test.effect.each([
    { scope: "a sync of every source", source: undefined },
    { scope: "a sync of that source", source: "team-handbook" },
  ])(
    "removes the link and the folder of a source's skill once it drops its guidance, through $scope",
    ({ source }) =>
      Effect.gen(function* () {
        const f = yield* fixture;
        yield* f.sync(true);
        expect(yield* f.fs.exists(f.skillFile)).toBe(true);

        yield* f.fs.writeFileString(f.path.join(f.handbook, "tack.yaml"), handbookYaml());
        const applied = yield* f.sync(true, source);
        expect(applied.plan.generatedSkills).toEqual([]);
        expect(yield* f.fs.exists(f.link)).toBe(false);
        expect(yield* f.fs.exists(f.path.dirname(f.skillFile))).toBe(false);
      }).pipe(Effect.scoped),
  );

  test.effect("turns a source's skill off in a namespace that excludes it", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      yield* f.sync(true);
      yield* setChoice(f.options, {
        namespace: { _tag: "project", projectName: "shop" },
        address: generatedSkillAddress(guidanceName),
        decision: "exclude",
      });
      const applied = yield* f.sync(true);
      expect(applied.plan.generatedSkills).toEqual([]);
      expect(yield* f.fs.exists(f.link)).toBe(false);

      // A hand-made folder of the name then keeps its place.
      yield* f.fs.makeDirectory(f.link);
      yield* f.sync(true);
      expect(yield* f.fs.exists(f.link)).toBe(true);
      expect(yield* f.fs.exists(f.skillFile)).toBe(false);
    }).pipe(Effect.scoped),
  );

  test.effect(
    "writes the user's guidance skills and the user's resources skill under the user's folder",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        // Nothing is linked for the user yet, so the user gets no generated skill.
        expect((yield* f.syncUser()).plan.generatedSkills).toEqual([]);
        expect(yield* f.fs.exists(f.resourcesLink)).toBe(false);

        yield* f.fs.writeFileString(
          f.path.join(f.handbook, "skills/deploy/SKILL.md"),
          bareSkillText("deploy", { tack: ["user-activation: default"] }),
        );
        const applied = yield* f.syncUser();
        expect(applied.plan.generatedSkills).toMatchObject([
          { namespace: { _tag: "user" }, name: "tack-user-resources", state: "missing" },
          { namespace: { _tag: "user" }, name: guidanceName, state: "missing" },
        ]);
        expect(yield* f.fs.realPath(f.path.dirname(f.userSkillFile))).toBe(
          f.path.join(f.generated, "user", guidanceName),
        );
        expect(yield* f.fs.readFileString(f.userSkillFile)).toContain("> Branch first.");
        const resources = yield* f.fs.readFileString(f.path.join(f.resourcesLink, "SKILL.md"));
        expect(resources).toContain("## team-handbook");
        expect(resources).toContain(`- Folder: \`${f.handbook}\``);
        expect(resources).toContain(
          "- Guidance: load the `team-handbook-guidance-tk` skill before you edit or rely on one of these.",
        );
        expect(resources).toContain("- `deploy` (skill): deploy");
        // It lists only the user's resources, and holds no guidance body.
        expect(resources).not.toContain("lint");
        expect(resources).not.toContain("Branch first.");
        // A project gets none of its own.
        yield* f.sync(true);
        expect(
          yield* f.fs.exists(f.path.join(f.project, ".claude", "skills", "tack-user-resources")),
        ).toBe(false);
      }).pipe(Effect.scoped),
  );

  test.effect(
    "gives the user the guidance skill only of a source with a skill or agent linked for the user",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        // The handbook's deploy skill is linked in the project only; the kit's lint for the user.
        yield* f.fs.writeFileString(
          f.path.join(f.kit, "skills/lint/SKILL.md"),
          bareSkillText("lint", { tack: ["user-activation: default"] }),
        );
        yield* f.sync(true);
        expect(yield* f.fs.exists(f.link)).toBe(true);
        expect((yield* f.syncUser()).plan.generatedSkills).toMatchObject([
          { namespace: { _tag: "user" }, name: "tack-user-resources" },
        ]);
        expect(yield* f.fs.exists(f.path.join(f.home, ".claude", "skills", guidanceName))).toBe(
          false,
        );
        expect(yield* f.fs.readDirectory(f.path.join(f.generated, "user"))).toEqual([
          "tack-user-resources",
        ]);
      }).pipe(Effect.scoped),
  );

  test.effect("turns the user's resources skill off when the user excludes it", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      yield* f.fs.writeFileString(
        f.path.join(f.handbook, "skills/deploy/SKILL.md"),
        bareSkillText("deploy", { tack: ["user-activation: default"] }),
      );
      yield* f.syncUser();
      expect(yield* f.fs.exists(f.resourcesLink)).toBe(true);
      yield* setChoice(f.options, {
        namespace: { _tag: "user" },
        address: generatedSkillAddress("tack-user-resources"),
        decision: "exclude",
      });
      const applied = yield* f.syncUser();
      expect(applied.plan.generatedSkills?.map((skill) => skill.name)).toEqual([guidanceName]);
      expect(yield* f.fs.exists(f.resourcesLink)).toBe(false);
    }).pipe(Effect.scoped),
  );

  test.effect(
    "leaves a source linked only for the user out of the project's skills, until the project mounts its docs",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        // The deploy skill is linked for the user, so the project leaves it to the user's link.
        yield* f.fs.writeFileString(
          f.path.join(f.handbook, "skills/deploy/SKILL.md"),
          bareSkillText("deploy", { tack: ["user-activation: default"] }),
        );
        yield* f.syncUser();
        yield* f.sync(true);
        expect(yield* f.fs.exists(f.skillFile)).toBe(false);
        expect(yield* f.fs.exists(f.userSkillFile)).toBe(true);

        yield* attachDocs(
          f.options,
          { projectName: "shop" },
          { reference: "team-handbook:runbooks" },
        );
        yield* f.sync(true);
        expect(yield* f.fs.readFileString(f.skillFile)).toContain(
          "- Docs mounts: `runbooks` at `.tack/docs/team-handbook/runbooks`",
        );
        expect((yield* f.status()).generatedSkills).toMatchObject([{ state: "current" }]);
      }).pipe(Effect.scoped),
  );

  test.effect(
    "writes no guidance skill for a project that links no source, or through no adapter",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        for (const skill of ["skills/deploy/SKILL.md", "skills/lint/SKILL.md"])
          yield* f.fs.writeFileString(
            f.path.join(skill.includes("deploy") ? f.handbook : f.kit, skill),
            bareSkillText(skill.includes("deploy") ? "deploy" : "lint", {
              tack: ["activation: opt-in"],
            }),
          );
        const preview = yield* f.sync(false);
        expect(preview.plan.generatedSkills).toEqual([]);
        yield* f.fs.writeFileString(
          f.path.join(f.handbook, "skills/deploy/SKILL.md"),
          bareSkillText("deploy"),
        );
        // An adapter that links skills must be enabled for a namespace to get guidance skills.
        yield* mutateStateFixture(f.options, (state) => ({
          ...state,
          data: { ...state.data, enabledAdapters: [] },
        }));
        expect((yield* f.sync(false)).plan.generatedSkills).toEqual([]);
        expect((yield* f.status()).generatedSkills).toBeUndefined();
        expect(
          (yield* runSyncCommand(f.options, {
            adapterOverride: [],
            apply: false,
            cwd: f.project,
            noDocs: false,
            selector: { _tag: "project", projectName: "shop" },
          })).plan.generatedSkills,
        ).toEqual([]);
      }).pipe(Effect.scoped),
  );

  test.effect(
    "removes the generated folder of a project the state no longer holds, and a left-over skill",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        const projects = f.path.join(f.generated, "projects");
        const gone = f.path.join(projects, "gone");
        const blog = f.path.join(projects, "blog");
        const leftOver = f.path.join(projects, "shop", "tack-sources");
        for (const folder of [f.path.join(gone, guidanceName), blog, leftOver])
          yield* f.fs.makeDirectory(folder, { recursive: true });
        yield* f.sync(true);
        expect(yield* f.fs.exists(gone)).toBe(false);
        expect(yield* f.fs.exists(blog)).toBe(true);
        expect(yield* f.fs.exists(leftOver)).toBe(false);
        expect(yield* f.fs.exists(f.skillFile)).toBe(true);
      }).pipe(Effect.scoped),
  );

  test.effect(
    "lists only what an enabled adapter delivers, and gives a source whose hooks alone reach the user its guidance skill",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        const team = f.path.join(f.root, "team");
        yield* writeUnder(team)(
          "tack.yaml",
          "version: 1\nname: team\nguidance:\n  - when: Reviewing.\n    body: Read it all.\nagents: [{ path: agents }]\nhooks: [{ path: hooks }]\n",
        );
        yield* writeUnder(team)("agents/auditor.md", agentText("auditor"));
        yield* writeUnder(team)("hooks/fmt.json", hookText("fmt"));
        const { registration } = yield* registerSource(f.options, { sourcePath: team });
        for (const address of [
          { kind: "agent", name: "auditor", sourceRegistrationId: registration.id },
          { kind: "hook", name: "fmt", sourceRegistrationId: registration.id },
        ] as const)
          yield* setChoice(f.options, {
            namespace: { _tag: "user" },
            address,
            decision: "include",
          });
        yield* mutateStateFixture(f.options, (state) => ({
          ...state,
          data: { ...state.data, enabledAdapters: ["codex"] },
        }));
        const names = (applied: Effect.Success<ReturnType<typeof f.syncUser>>) =>
          (applied.plan.generatedSkills ?? []).map(({ name }) => name).sort();
        // Codex links no agent but writes the hook, so the source's guidance reaches the user and
        // nothing that is not built in is listed.
        expect(names(yield* f.syncUser())).toEqual(["team-guidance-tk"]);
        yield* enableAdapters(f.options, ["claude"]);
        const both = yield* f.syncUser();
        expect(names(both)).toEqual(["tack-user-resources", "team-guidance-tk"]);
        expect(yield* f.fs.readFileString(f.path.join(f.resourcesLink, "SKILL.md"))).toContain(
          "`auditor` (agent)",
        );
      }).pipe(Effect.scoped),
  );

  test.effect(
    "writes the hook entries and records the source of each guidance skill before it removes a folder no link points at, and forgets the source of one nothing names",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        const team = f.path.join(f.root, "team");
        yield* writeUnder(team)(
          "tack.yaml",
          "version: 1\nname: team\nguidance:\n  - when: Reviewing.\n    body: Read it all.\nhooks: [{ path: hooks }]\n",
        );
        yield* writeUnder(team)("hooks/fmt.json", hookText("fmt"));
        yield* writeUnder(team)("hooks/guard.json", hookText("guard"));
        const { registration } = yield* registerSource(f.options, { sourcePath: team });
        const include = (name: string) =>
          setChoice(f.options, {
            namespace: { _tag: "user" },
            address: { kind: "hook", name, sourceRegistrationId: registration.id },
            decision: "include",
          });
        const teamOwner = { name: "team-guidance-tk", sourceRegistrationId: registration.id };
        yield* include("fmt");
        yield* f.syncUser();
        yield* include("guard");
        // The folder of the user's generated skills keeps a left-over folder it cannot remove.
        const user = f.path.join(f.generated, "user");
        yield* f.fs.makeDirectory(f.path.join(user, "left-over"));
        yield* f.fs.chmod(user, 0o500);
        const failure = yield* f
          .syncUser()
          .pipe(Effect.flip, Effect.ensuring(f.fs.chmod(user, 0o755).pipe(Effect.orDie)));
        expect(failure).toMatchObject({ _tag: "StateStorageError" });
        const written = yield* readState(f.options);
        expect(written.data.settingsEntries?.map(({ resource }) => resource.name).sort()).toEqual([
          "fmt",
          "guard",
        ]);
        expect(written.data.guidanceOwners).toContainEqual(teamOwner);

        // Once no source has guidance, no guidance skill is linked and none keeps its source.
        yield* writeUnder(team)("tack.yaml", "version: 1\nname: team\nhooks: [{ path: hooks }]\n");
        yield* writeUnder(f.handbook)("tack.yaml", handbookYaml());
        yield* f.syncUser();
        expect((yield* readState(f.options)).data.guidanceOwners).toBeUndefined();
      }).pipe(Effect.scoped),
  );

  test.effect("counts a hook of the user in the user target the command names", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      const team = f.path.join(f.root, "team");
      yield* writeUnder(team)(
        "tack.yaml",
        handbookYaml("Ask the team.")
          .replace("name: team-handbook", "name: team")
          .replace(/skills: [^]*$/u, "hooks: [{ path: hooks }]\n"),
      );
      yield* writeUnder(team)("hooks/fmt.json", hookText("fmt"));
      const { registration } = yield* registerSource(f.options, { sourcePath: team });
      yield* setChoice(f.options, {
        namespace: { _tag: "user" },
        address: { kind: "hook", name: "fmt", sourceRegistrationId: registration.id },
        decision: "include",
      });
      const { homeDirectory: _unknown, ...options } = f.options;
      const status = yield* runStatus(options, {
        cwd: f.home,
        selector: { _tag: "user" },
        userTarget: f.home,
      });
      expect(status.generatedSkills?.map(({ name }) => name)).toContain("team-guidance-tk");
    }).pipe(Effect.scoped),
  );

  test.effect("fails as a state storage error when the skill cannot be written", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      const projects = f.path.join(f.generated, "projects");
      yield* f.fs.makeDirectory(projects, { recursive: true });
      yield* f.fs.chmod(projects, 0o500);
      const failure = yield* f
        .sync(true)
        .pipe(Effect.flip, Effect.ensuring(f.fs.chmod(projects, 0o755).pipe(Effect.orDie)));
      expect(failure).toMatchObject({
        _tag: "StateStorageError",
        operation: "write the generated skills",
      });
      expect(yield* f.fs.exists(f.link)).toBe(false);
    }).pipe(Effect.scoped),
  );
});
