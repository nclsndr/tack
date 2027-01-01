import { skillText } from "#test/support/source-tree.ts";
import { fakeGit } from "#test/support/fake-git.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import {
  Source,
  SourceRegistrationPayloadSchema,
  makeSourceService,
} from "../../src/features/sources/source.ts";
import { SourceRemovalPlanSchema } from "../../src/features/removal/source-removal.ts";
import { ProjectRemovalPlanSchema } from "../../src/features/removal/project-removal.ts";
import type { GitService } from "../../src/services/git.ts";
import { exitCodeForEnvelope } from "../../src/cli/envelope/public-outcome.ts";
import { readState } from "../../src/services/state-store.ts";
import { managedLinksOf } from "../../src/domain/links/link-record-schema.ts";
import { managedMountsOf } from "../../src/domain/links/mount-schema.ts";
import { generatedSkillAddress } from "../../src/domain/generated/generated-skill.ts";
import { DoctorReportSchema } from "../../src/domain/doctor/doctor-schema.ts";
import { runHost } from "#test/support/host-runner.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { mutateStateFixture, stateOptionsAt } from "#test/support/state-fixture.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { hintsIn } from "#test/support/hints.ts";
import { write } from "#test/support/source-tree.ts";

const registrationOf = Schema.decodeUnknownSync(SourceRegistrationPayloadSchema);
const sourcePlanOf = Schema.decodeUnknownSync(SourceRemovalPlanSchema);
const projectPlanOf = Schema.decodeUnknownSync(ProjectRemovalPlanSchema);

const makeTack =
  (stateDirectory: string, git: GitService, home: string) => (args: ReadonlyArray<string>) =>
    runHost({
      args: ["--json", ...args],
      git,
      env: { HOME: home, TACK_STATE_DIR: stateDirectory },
    });

type Tack = ReturnType<typeof makeTack>;

/**
 * A machine with two sources, `brain` (the skill `review`, the docs `guide` and guidance, so each
 * namespace that links it gets the skill `brain-guidance-tk`) and `tools` (the skill `lint`, which
 * declares `depends-on: [brain]`), and the project `demo` with codex enabled.
 */
const withRemovalWorld = <A, E, R>(
  use: (world: {
    readonly brain: string;
    readonly brainId: string;
    readonly home: string;
    readonly options: {
      readonly stateDirectory: string;
      readonly homeDirectory: string;
    };
    readonly repository: string;
    readonly root: string;
    readonly tack: Tack;
    readonly toolsId: string;
  }) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.realPath(
      yield* fs.makeTempDirectoryScoped({ prefix: "tack-removal-host-" }),
    );
    const home = path.join(root, "home");
    const repository = path.join(root, "repo");
    const stateDirectory = path.join(root, "state");
    const brain = path.join(root, "brain");
    const tools = path.join(root, "tools");
    yield* fs.makeDirectory(home, { recursive: true });
    yield* fs.makeDirectory(path.join(repository, ".git"), { recursive: true });
    yield* write(
      path.join(brain, "tack.yaml"),
      "version: 1\nname: brain\nguidance:\n  - when: Always.\n    body: Branch first.\nskills:\n  - path: skills\ndocs:\n  - name: guide\n    path: guide\n",
    );
    yield* write(
      path.join(brain, "skills", "review", "SKILL.md"),
      skillText("review", { description: "Review", body: "" }),
    );
    yield* write(path.join(brain, "guide", "a.md"), "# A\n");
    yield* write(
      path.join(tools, "tack.yaml"),
      "version: 1\nname: tools\ndepends-on: [brain]\nskills:\n  - path: skills\n",
    );
    yield* write(
      path.join(tools, "skills", "lint", "SKILL.md"),
      skillText("lint", { description: "Lint", body: "" }),
    );
    const git = fakeGit(path.join(repository, ".git"), [{ path: repository }]);
    const tack = makeTack(stateDirectory, git, home);
    const idOf = (stdout: string) => {
      return registrationOf(decodeEnvelope(stdout).applied).registration.id;
    };
    yield* tack(["state", "init"]);
    yield* tack(["extension", "enable", "docs"]);
    const brainId = idOf((yield* tack(["source", "add", brain, "--apply"])).stdout);
    const toolsId = idOf((yield* tack(["source", "add", tools, "--apply"])).stdout);
    yield* tack(["project", "add", "demo", "--repository-cwd", repository, "--apply"]);
    yield* tack(["adapter", "enable", "codex", "--apply"]);
    return yield* use({
      brain,
      brainId,
      home,
      options: stateOptionsAt(stateDirectory, home),
      repository,
      root,
      tack,
      toolsId,
    });
  });

/** Runs `effect` with Tack's own built-in source, which the live test layer leaves out. */
const withBuiltIns = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const builtins = {
      id: "00000000-0000-4000-8000-0000000000b2",
      canonicalPath: yield* fs.realPath(new URL("../../src/builtins", import.meta.url).pathname),
    };
    const source = makeSourceService(yield* SecureRandom.SecureRandom, fs, yield* Path.Path, [
      builtins,
    ]);
    return yield* effect.pipe(Effect.provideService(Source, source));
  });

const run = Effect.fnUntraced(function* (tack: Tack, args: ReadonlyArray<string>) {
  const envelope = decodeEnvelope((yield* tack(args)).stdout);
  return { envelope, exitCode: exitCodeForEnvelope(envelope) };
});

const review = (sourceRegistrationId: string) => ({
  kind: "skill",
  name: "review",
  sourceRegistrationId,
});

/**
 * Picks and delivers `brain:review` in `demo` and at user level, and mounts `guide` in `demo`. The
 * user pick comes after the project sync, so `demo` keeps the link it made before.
 */
const deliverBrain = Effect.fnUntraced(function* (tack: Tack, userSyncExit = 0) {
  for (const args of [
    ["pick", "include", "brain:skill:review", "--project", "demo"],
    ["docs", "attach", "brain:guide", "--project", "demo"],
    ["sync", "--project", "demo", "--apply"],
    ["pick", "include", "brain:skill:review", "--user"],
  ])
    expect((yield* run(tack, args)).exitCode).toBe(0);
  expect((yield* run(tack, ["sync", "--user", "--apply"])).exitCode).toBe(userSyncExit);
});

it.layer(LiveTestLayer)("source and project removal", (removalIt) => {
  removalIt.effect(
    "previews then removes a source with its links, docs mount, picks and attachments",
    () =>
      withRemovalWorld(({ brain, brainId, options, tack, toolsId }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* deliverBrain(tack);
          const before = yield* readState(options);
          const brainLinks = managedLinksOf(before.data.links).filter(
            (evidence) => evidence.address.sourceRegistrationId === brainId,
          );
          expect(brainLinks).toHaveLength(2);
          expect(managedMountsOf(before.data.links)).toHaveLength(1);
          // Each sync recorded the source of the guidance skill it linked.
          expect(before.data.guidanceOwners).toEqual([
            { name: "brain-guidance-tk", sourceRegistrationId: brainId },
          ]);

          const preview = yield* run(tack, ["source", "remove", "brain"]);
          expect(preview.exitCode).toBe(0);
          expect(preview.envelope).toMatchObject({
            applied: null,
            command: "source remove",
            plan: {
              kind: "source-removal-plan",
              version: 1,
              source: { id: brainId, label: "brain", canonicalPath: yield* fs.realPath(brain) },
              picks: [
                { namespace: { _tag: "user" }, address: review(brainId), decision: "include" },
                {
                  namespace: { _tag: "project", projectName: "demo" },
                  address: review(brainId),
                  decision: "include",
                },
              ],
              docsAttachments: [
                { projectName: "demo", sourceRegistrationId: brainId, name: "guide" },
              ],
              profileApplications: [],
              dependants: [{ sourceRegistrationId: toolsId, label: "tools", reason: "depends-on" }],
              removal: {
                cause: "clean",
                scope: {
                  _tag: "source",
                  sourceRegistrationId: brainId,
                  generatedSkills: ["brain-guidance-tk"],
                },
                mountActions: [{ action: "remove", evidence: { projectName: "demo" } }],
              },
            },
          });
          const plan = sourcePlanOf(preview.envelope.plan);
          // The source's guidance skill goes with it, at user level and from the project.
          expect(
            plan.removal.actions.map(({ _tag, evidence }) => [
              _tag,
              evidence.target._tag,
              evidence.address,
            ]),
          ).toEqual([
            ["remove", "user", generatedSkillAddress("brain-guidance-tk")],
            ["remove", "user", review(brainId)],
            ["remove", "project-root", generatedSkillAddress("brain-guidance-tk")],
            ["remove", "project-root", review(brainId)],
          ]);
          expect(yield* readState(options)).toEqual(before);

          const applied = yield* run(tack, ["source", "remove", "brain", "--apply"]);
          expect(applied.exitCode).toBe(0);
          expect(applied.envelope).toMatchObject({
            command: "source remove",
            applied: { kind: "source-removal-application", version: 1, source: { id: brainId } },
          });
          for (const action of plan.removal.actions)
            expect(yield* fs.exists(action.destinationPath)).toBe(false);
          const after = yield* readState(options);
          expect(after.data.sources.map((source) => source.id)).toEqual([toolsId]);
          expect(after.data).not.toHaveProperty("guidanceOwners");
          expect(after.data.userChoices).toEqual([]);
          expect(after.data.projects[0]?.choices ?? []).toEqual([]);
          expect(after.data.projects[0]?.extensions?.docs?.attachments ?? []).toEqual([]);
          expect(
            after.data.links.filter((record) => record.resource.sourceRegistrationId === brainId),
          ).toEqual([]);
          // The source directory is the author's: removal never touches it.
          expect(yield* fs.exists(brain)).toBe(true);

          const again = yield* run(tack, ["source", "remove", "brain"]);
          expect(again.envelope).toMatchObject({
            status: "failure",
            diagnostics: [{ code: "source-not-found" }],
            next: ["tack source"],
          });
          expect(again.exitCode).toBe(2);
        }),
      ),
  );

  removalIt.effect("removes a source that is gone by its registration ID", () =>
    withRemovalWorld(({ brain, brainId, options, tack }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* deliverBrain(tack);
        yield* fs.remove(brain, { recursive: true });
        // A source that is gone has no label, so only its registration ID names it.
        expect((yield* run(tack, ["source", "remove", "brain"])).envelope).toMatchObject({
          diagnostics: [{ code: "source-not-found" }],
        });
        const preview = yield* run(tack, ["source", "remove", brainId]);
        expect(preview.envelope).toMatchObject({
          plan: {
            source: { id: brainId },
            removal: { mountActions: [{ action: "remove", evidence: { projectName: "demo" } }] },
          },
        });
        expect(sourcePlanOf(preview.envelope.plan).source).not.toHaveProperty("label");
        const applied = yield* run(tack, ["source", "remove", brainId, "--apply"]);
        expect(applied.exitCode).toBe(0);
        const after = yield* readState(options);
        expect(after.data.sources.some((source) => source.id === brainId)).toBe(false);
        expect(
          managedLinksOf(after.data.links).filter(
            (evidence) => evidence.address.sourceRegistrationId === brainId,
          ),
        ).toEqual([]);
      }),
    ),
  );

  const brainDeclaration = (name: string, guidance: boolean) =>
    `version: 1\nname: ${name}\n${guidance ? "guidance:\n  - when: Always.\n    body: Branch first.\n" : ""}skills:\n  - path: skills\ndocs:\n  - name: guide\n    path: guide\n`;

  removalIt.effect.each([
    {
      trigger: "its folder is gone",
      change: (brain: string) =>
        Effect.flatMap(FileSystem.FileSystem, (fs) => fs.remove(brain, { recursive: true })),
      reference: undefined,
    },
    {
      trigger: "its tack.yaml is broken",
      change: (brain: string) => write(`${brain}/tack.yaml`, "version: 1\nname: [\n"),
      reference: undefined,
    },
    {
      trigger: "its label was renamed",
      change: (brain: string) => write(`${brain}/tack.yaml`, brainDeclaration("brain2", true)),
      reference: "brain2",
    },
    {
      trigger: "its guidance was deleted",
      change: (brain: string) => write(`${brain}/tack.yaml`, brainDeclaration("brain", false)),
      reference: "brain",
    },
  ])("removes every link of the guidance skill of a source when $trigger since its sync", (row) =>
    withRemovalWorld(({ brain, brainId, options, tack }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* deliverBrain(tack);
        yield* row.change(brain);
        const reference = row.reference ?? brainId;
        const preview = yield* run(tack, ["source", "remove", reference]);
        expect(preview.envelope).toMatchObject({
          plan: {
            removal: {
              scope: { _tag: "source", generatedSkills: ["brain-guidance-tk"] },
            },
          },
        });
        const guidance = sourcePlanOf(preview.envelope.plan).removal.actions.filter(
          ({ evidence }) => evidence.address.name === "brain-guidance-tk",
        );
        expect(guidance.map(({ evidence }) => evidence.target._tag)).toEqual([
          "user",
          "project-root",
        ]);
        expect((yield* run(tack, ["source", "remove", reference, "--apply"])).exitCode).toBe(0);
        for (const action of guidance) expect(yield* fs.exists(action.destinationPath)).toBe(false);
        // The user's resources skill stays linked until the next user sync rewrites it.
        expect(
          managedLinksOf((yield* readState(options)).data.links)
            .map(({ address }) => address.name)
            .sort(),
        ).toEqual(["lint", "tack-user-resources"]);
      }),
    ),
  );

  removalIt.effect(
    "removes the guidance links of a renamed source from a project under a fixed profile, and the excludes of its guidance skill, and keeps another source's",
    () =>
      withRemovalWorld(({ brain, brainId, options, root, tack, toolsId }) =>
        Effect.gen(function* () {
          yield* write(
            `${root}/tools/tack.yaml`,
            "version: 1\nname: tools\ndepends-on: [brain]\nguidance:\n  - when: Linting.\n    body: Run it.\nskills:\n  - path: skills\n",
          );
          yield* deliverBrain(tack);
          expect(
            (yield* run(tack, ["pick", "exclude", "generated:skill:brain-guidance-tk", "--user"]))
              .exitCode,
          ).toBe(0);
          // A fixed application of another source's profile holds a member of `brain`.
          yield* mutateStateFixture(options, (state) => ({
            format: 1,
            data: {
              ...state.data,
              profileApplications: [
                {
                  namespace: { _tag: "project", projectName: "demo" },
                  profileName: "kit",
                  sourceRegistrationId: toolsId,
                  direct: [{ ...review(brainId), kind: "skill" }],
                  inventory: [{ ...review(brainId), kind: "skill" }],
                  targets: [],
                },
              ],
            },
          }));
          yield* write(`${brain}/tack.yaml`, brainDeclaration("brain2", true));
          const preview = yield* run(tack, ["source", "remove", "brain2"]);
          const exclude = {
            namespace: { _tag: "user" },
            address: generatedSkillAddress("brain-guidance-tk"),
            decision: "exclude",
          };
          expect(sourcePlanOf(preview.envelope.plan).picks).toContainEqual(exclude);
          expect(
            sourcePlanOf(preview.envelope.plan)
              .removal.actions.filter(
                ({ evidence }) => evidence.address.name === "brain-guidance-tk",
              )
              .map(({ evidence }) => evidence.target._tag),
          ).toEqual(["user", "project-root"]);
          expect((yield* run(tack, ["source", "remove", "brain2", "--apply"])).exitCode).toBe(0);
          const after = yield* readState(options);
          expect(after.data.userChoices).toEqual([]);
          expect(
            managedLinksOf(after.data.links).flatMap(({ address }) =>
              address.name.endsWith("-guidance-tk") ? [address.name] : [],
            ),
          ).toEqual(["tools-guidance-tk"]);
        }),
      ),
  );

  removalIt.effect(
    "removes the skills Tack generated with their last link, and keeps one a removal still owes",
    () =>
      withRemovalWorld(({ options, root, tack }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const state = yield* fs.realPath(`${root}/state`);
          const generated = (...parts: ReadonlyArray<string>) =>
            fs.exists([state, "generated", ...parts].join("/"));
          yield* deliverBrain(tack);
          expect(yield* generated("projects", "demo", "brain-guidance-tk")).toBe(true);
          expect(yield* generated("user", "brain-guidance-tk")).toBe(true);

          expect((yield* run(tack, ["project", "remove", "demo", "--apply"])).exitCode).toBe(0);
          expect(yield* generated("projects", "demo", "brain-guidance-tk")).toBe(false);
          expect(yield* generated("user", "brain-guidance-tk")).toBe(true);

          // A link Tack cannot remove keeps the folder it points at.
          const user = managedLinksOf((yield* readState(options)).data.links).find(
            ({ address }) => address.name === "brain-guidance-tk",
          );
          const destination = `${options.homeDirectory}/.agents/skills/brain-guidance-tk`;
          expect(user).toBeDefined();
          yield* fs.remove(destination);
          yield* fs.writeFileString(destination, "foreign\n");
          expect((yield* run(tack, ["source", "remove", "brain", "--apply"])).exitCode).toBe(1);
          expect(yield* generated("user", "brain-guidance-tk")).toBe(true);

          yield* fs.remove(destination);
          expect(
            (yield* run(tack, ["state", "clean", "--pending", "--all", "--apply"])).exitCode,
          ).toBe(0);
          expect(yield* generated("user", "brain-guidance-tk")).toBe(false);
        }),
      ),
  );

  removalIt.effect(
    "keeps a generated skill a sync wrote but could not link when it removes another source, so doctor stays as it was",
    () =>
      withRemovalWorld(({ home, root, tack }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          // A hand-made folder holds the place of the user's resources skill.
          yield* write(`${home}/.agents/skills/tack-user-resources/SKILL.md`, "# Mine\n");
          yield* deliverBrain(tack, 1);
          const folder = `${yield* fs.realPath(`${root}/state`)}/generated/user/tack-user-resources`;
          expect(yield* fs.exists(folder)).toBe(true);
          const links = Effect.map(run(tack, ["doctor"]), ({ envelope }) =>
            Schema.decodeUnknownSync(DoctorReportSchema)(envelope.result).checks.find(
              ({ id }) => id === "links",
            ),
          );
          const before = yield* links;
          expect(before?.message).toContain("1 hand-made entry kept");
          expect(before?.message).not.toContain("generated skill");
          expect((yield* run(tack, ["source", "remove", "tools", "--apply"])).exitCode).toBe(0);
          expect(yield* fs.exists(folder)).toBe(true);
          expect(yield* links).toEqual(before);
        }),
      ),
  );

  removalIt.effect(
    "reports a generated folder it cannot remove as a storage error once the links are gone",
    () =>
      withRemovalWorld(({ options, root, tack }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* deliverBrain(tack);
          const demo = `${yield* fs.realPath(`${root}/state`)}/generated/projects/demo`;
          const removed = yield* Effect.gen(function* () {
            yield* fs.chmod(demo, 0o500);
            return yield* run(tack, ["project", "remove", "demo", "--apply"]);
          }).pipe(Effect.ensuring(fs.chmod(demo, 0o755).pipe(Effect.orDie)));
          expect(removed.envelope).toMatchObject({
            status: "failure",
            classification: "persistence",
            diagnostics: [
              {
                code: "state-storage-failed",
                details: {
                  operation: "remove the unlinked generated skills",
                  path: `${demo}/brain-guidance-tk`,
                },
              },
            ],
          });
          expect(
            managedLinksOf((yield* readState(options)).data.links).filter(
              ({ target }) => target._tag === "project-root",
            ),
          ).toEqual([]);
          expect(yield* fs.exists(`${demo}/brain-guidance-tk`)).toBe(true);
        }),
      ),
  );

  removalIt.effect.each([
    { case: "linked for the user", exclude: false, handMade: false, listed: true },
    { case: "excluded for the user", exclude: true, handMade: false, listed: false },
    { case: "kept out by a hand-made folder", exclude: false, handMade: true, listed: false },
  ])("says the user's resources skill lists the source only while it is $case", (row) =>
    withRemovalWorld(({ home, tack }) =>
      Effect.gen(function* () {
        if (row.handMade)
          yield* write(`${home}/.agents/skills/tack-user-resources/SKILL.md`, "# Mine\n");
        yield* deliverBrain(tack, row.handMade ? 1 : 0);
        if (row.exclude)
          for (const args of [
            ["pick", "exclude", "generated:skill:tack-user-resources", "--user"],
            ["sync", "--user", "--apply"],
          ])
            expect((yield* run(tack, args)).exitCode).toBe(0);
        const plan = sourcePlanOf((yield* run(tack, ["source", "remove", "brain"])).envelope.plan);
        expect(plan.listedForUser).toBe(row.listed ? true : undefined);
      }),
    ),
  );

  removalIt.effect.each([
    { case: "its folder is gone", breaks: "folder" },
    { case: "its tack.yaml is broken", breaks: "declaration" },
  ])("says the user's resources skill still lists a source Tack cannot read when $case", (row) =>
    withRemovalWorld(({ brain, brainId, home, options, repository, tack }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* deliverBrain(tack);
        if (row.breaks === "folder") yield* fs.rename(brain, `${brain}-away`);
        else yield* write(`${brain}/tack.yaml`, "version: [\n");
        const removed = yield* runHost({
          args: ["source", "remove", brainId, "--apply"],
          git: fakeGit(`${repository}/.git`, [{ path: repository }]),
          env: { HOME: home, TACK_STATE_DIR: options.stateDirectory },
        });
        expect(removed.stdout.replace(/\s+/gu, " ")).toContain(
          "The skill tack-user-resources still lists this source until the next `tack sync --user --apply` rewrites it.",
        );
        expect(hintsIn(removed.stdout)).toContain("tack sync --user --apply");
      }),
    ),
  );

  removalIt.effect(
    "reads from the written user's resources skill whether it still lists a source with no user link left",
    () =>
      withRemovalWorld(({ brainId, options, root, tack }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* deliverBrain(tack);
          // Only the skill as written still names the source: its user links are gone.
          yield* mutateStateFixture(options, (state) => ({
            ...state,
            data: {
              ...state.data,
              links: state.data.links.filter(
                ({ target, resource }) =>
                  target._tag !== "user" || resource.sourceRegistrationId !== brainId,
              ),
            },
          }));
          const listed = Effect.map(
            run(tack, ["source", "remove", "brain"]),
            ({ envelope }) => sourcePlanOf(envelope.plan).listedForUser,
          );
          expect(yield* listed).toBe(true);
          const skill = `${yield* fs.realPath(`${root}/state`)}/generated/user/tack-user-resources/SKILL.md`;
          yield* fs.remove(skill);
          expect(yield* listed).toBeUndefined();
        }),
      ),
  );

  /** Forgets the recorded source of every guidance skill, as a state written before that record. */
  const forgetGuidanceOwners = (options: Parameters<typeof mutateStateFixture>[0]) =>
    mutateStateFixture(options, ({ format, data: { guidanceOwners: _owners, ...data } }) => ({
      format,
      data,
    }));

  removalIt.effect.each([{ recorded: true }, { recorded: false }])(
    "keeps the guidance links and the exclude of another guided source whose folder cannot be read (sources recorded: $recorded)",
    ({ recorded }) =>
      withRemovalWorld(({ brain, options, tack }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* deliverBrain(tack);
          const exclude = ["pick", "exclude", "generated:skill:brain-guidance-tk", "--user"];
          expect((yield* run(tack, exclude)).exitCode).toBe(0);
          if (recorded === false) yield* forgetGuidanceOwners(options);
          const before = yield* readState(options);
          yield* fs.rename(brain, `${brain}-moved`);
          const plan = sourcePlanOf(
            (yield* run(tack, ["source", "remove", "tools"])).envelope.plan,
          );
          expect(plan.removal.scope).not.toHaveProperty("generatedSkills");
          expect(plan.picks).toEqual([]);
          // Without a recorded source, the preview says that Tack keeps the exclude.
          expect(plan.excludesKept).toEqual(
            recorded
              ? undefined
              : [
                  {
                    namespace: { _tag: "user" },
                    address: generatedSkillAddress("brain-guidance-tk"),
                    decision: "exclude",
                  },
                ],
          );
          expect((yield* run(tack, ["source", "remove", "tools", "--apply"])).exitCode).toBe(0);
          const after = yield* readState(options);
          expect(after.data.userChoices).toEqual(before.data.userChoices);
          expect(
            managedLinksOf(after.data.links).filter(
              ({ address }) => address.name === "brain-guidance-tk",
            ),
          ).toEqual(
            managedLinksOf(before.data.links).filter(
              ({ address }) => address.name === "brain-guidance-tk",
            ),
          );
        }),
      ),
  );

  removalIt.effect.each([
    { trigger: "it reads as at its sync", gone: false },
    { trigger: "its folder is gone", gone: true },
  ])(
    "with no recorded source of a guidance skill, removes the links no other source could have and only the excludes of the source's own, when $trigger",
    ({ gone }) =>
      withRemovalWorld(({ brain, brainId, options, tack }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* deliverBrain(tack);
          const exclude = ["pick", "exclude", "generated:skill:brain-guidance-tk", "--user"];
          expect((yield* run(tack, exclude)).exitCode).toBe(0);
          yield* forgetGuidanceOwners(options);
          if (gone) yield* fs.remove(brain, { recursive: true });
          const plan = sourcePlanOf(
            (yield* run(tack, ["source", "remove", brainId])).envelope.plan,
          );
          expect(plan.removal.scope).toMatchObject({ generatedSkills: ["brain-guidance-tk"] });
          const userExclude = {
            namespace: { _tag: "user" },
            address: generatedSkillAddress("brain-guidance-tk"),
            decision: "exclude",
          };
          // The exclude goes only when the source still reads with that guidance skill.
          expect(plan.picks.some(({ decision }) => decision === "exclude")).toBe(gone === false);
          expect(plan.excludesKept).toEqual(gone ? [userExclude] : undefined);
          expect((yield* run(tack, ["source", "remove", brainId, "--apply"])).exitCode).toBe(0);
          const after = yield* readState(options);
          expect(
            managedLinksOf(after.data.links).flatMap(({ address }) =>
              address.name.endsWith("-guidance-tk") ? [address.name] : [],
            ),
          ).toEqual([]);
        }),
      ),
  );

  removalIt.effect(
    "keeps the generated skills of a project a reset still owes the removal of a link into, through the next sync",
    () =>
      withRemovalWorld(({ repository, root, tack }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* deliverBrain(tack);
          const skills = `${repository}/.agents/skills`;
          const folder = `${yield* fs.realPath(`${root}/state`)}/generated/projects/demo/brain-guidance-tk`;
          yield* Effect.gen(function* () {
            yield* fs.chmod(skills, 0o555);
            expect((yield* run(tack, ["state", "reset", "--apply"])).exitCode).toBe(1);
            expect(yield* fs.exists(folder)).toBe(true);
            // The project is gone from the state, and the sync that enabling an adapter runs
            // still keeps the folder the owed link points at.
            expect((yield* run(tack, ["adapter", "enable", "codex", "--apply"])).exitCode).toBe(0);
            expect(yield* fs.exists(folder)).toBe(true);
            expect(yield* fs.exists(`${skills}/brain-guidance-tk/SKILL.md`)).toBe(true);
          }).pipe(Effect.ensuring(fs.chmod(skills, 0o755).pipe(Effect.orDie)));
        }),
      ),
  );

  removalIt.effect(
    "drops the profile applications a source publishes and reports the members others lose",
    () =>
      withRemovalWorld(({ brainId, options, root, tack, toolsId }) =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const lint = { kind: "skill" as const, name: "lint", sourceRegistrationId: toolsId };
          const brainReview = {
            kind: "skill" as const,
            name: "review",
            sourceRegistrationId: brainId,
          };
          const bundleId = "00000000-0000-4000-8000-0000000000b1";
          yield* mutateStateFixture(options, (state) => ({
            format: 1,
            data: {
              ...state.data,
              sources: [
                ...state.data.sources,
                {
                  id: bundleId,
                  canonicalPath: path.join(root, "state", "bundles", "a"),
                  bundle: {
                    identity: "a".repeat(64),
                    sourceKey: "shared",
                    bindings: { brain: brainId },
                    sourceKeys: { brain: "brain" },
                    files: [],
                  },
                },
              ],
              profileApplications: [
                {
                  namespace: { _tag: "project", projectName: "demo" },
                  profileName: "ci",
                  sourceRegistrationId: brainId,
                  direct: [brainReview],
                  inventory: [brainReview],
                  targets: [],
                },
                {
                  namespace: { _tag: "user" },
                  profileName: "kit",
                  sourceRegistrationId: toolsId,
                  direct: [lint],
                  inventory: [lint, brainReview],
                  targets: [],
                },
              ],
            },
          }));

          const preview = yield* run(tack, ["source", "remove", "brain"]);
          expect(preview.envelope).toMatchObject({
            plan: {
              profileApplications: [
                {
                  namespace: { _tag: "project", projectName: "demo" },
                  profileName: "ci",
                  sourceRegistrationId: brainId,
                  outcome: "dropped",
                  members: [brainReview],
                },
                {
                  namespace: { _tag: "user" },
                  profileName: "kit",
                  sourceRegistrationId: toolsId,
                  outcome: "unresolved",
                  members: [brainReview],
                },
              ],
              // Inspection lists bundle-provided sources first.
              dependants: [
                { sourceRegistrationId: bundleId, reason: "bundle-binding" },
                { sourceRegistrationId: toolsId, label: "tools", reason: "depends-on" },
              ],
            },
          });

          // A bundle-provided source owns retained bytes, so this round refuses it.
          expect((yield* run(tack, ["source", "remove", bundleId])).envelope).toMatchObject({
            status: "failure",
            diagnostics: [{ code: "source-bundle-provided" }],
          });

          expect((yield* run(tack, ["source", "remove", "brain", "--apply"])).exitCode).toBe(0);
          const after = yield* readState(options);
          expect(after.data.profileApplications?.map((entry) => entry.profileName)).toEqual([
            "kit",
          ]);

          // A source that no fixed application uses affects none of them.
          const extra = path.join(root, "extra");
          yield* write(
            path.join(extra, "tack.yaml"),
            "version: 1\nname: extra\nskills: [{path: skills}]\n",
          );
          yield* write(
            path.join(extra, "skills", "x", "SKILL.md"),
            skillText("x", { description: "X", body: "" }),
          );
          yield* tack(["source", "add", extra, "--apply"]);
          expect((yield* run(tack, ["source", "remove", "extra"])).envelope).toMatchObject({
            plan: { profileApplications: [], dependants: [] },
          });
        }),
      ),
  );

  removalIt.effect(
    "refuses the built-in source, and gives a label two sources declare to the other once one is gone",
    () =>
      withBuiltIns(
        withRemovalWorld(({ root, tack }) =>
          Effect.gen(function* () {
            const path = yield* Path.Path;
            expect((yield* run(tack, ["source", "remove", "tack"])).envelope).toMatchObject({
              status: "failure",
              diagnostics: [{ code: "source-builtin" }],
            });
            const twins = [path.join(root, "twin-a"), path.join(root, "twin-b")];
            const ids: Array<string> = [];
            const declaration = (name: string) =>
              `version: 1\nname: ${name}\nskills: [{path: skills}]\n`;
            for (const twin of twins) {
              // Source add refuses a taken name, so each registers under its own.
              yield* write(path.join(twin, "tack.yaml"), declaration(path.basename(twin)));
              const skill = `x-${path.basename(twin)}`;
              yield* write(
                path.join(twin, "skills", skill, "SKILL.md"),
                skillText(skill, { description: "X", body: "" }),
              );
              ids.push(
                registrationOf(
                  decodeEnvelope((yield* tack(["source", "add", twin, "--apply"])).stdout).applied,
                ).registration.id,
              );
            }
            // Both take the same name after registration, so the label names neither.
            for (const twin of twins)
              yield* write(path.join(twin, "tack.yaml"), declaration("twin"));
            const [gone = "", kept = ""] = ids;
            expect((yield* run(tack, ["source", "remove", "twin", "--apply"])).exitCode).not.toBe(
              0,
            );
            const removed = yield* run(tack, ["source", "remove", gone, "--apply"]);
            expect(removed.exitCode).toBe(0);
            expect(removed.envelope.applied).toMatchObject({ source: { id: gone } });
            // Once it is gone, the other source carries the label on the next read.
            expect((yield* run(tack, ["source"])).envelope.result).toMatchObject({
              sources: expect.arrayContaining([
                expect.objectContaining({
                  registration: expect.objectContaining({ id: kept }),
                  label: "twin",
                  labelOrigin: "declared",
                }),
              ]),
            });
          }),
        ),
      ),
  );

  removalIt.effect(
    "previews then removes a whole project with its links, docs mount, picks and attachments",
    () =>
      withRemovalWorld(({ brainId, options, repository, tack }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* deliverBrain(tack);
          const ci = {
            namespace: { _tag: "project" as const, projectName: "demo" },
            profileName: "ci",
            sourceRegistrationId: brainId,
          };
          yield* mutateStateFixture(options, (state) => ({
            format: 1,
            data: {
              ...state.data,
              profileApplications: [
                { ...ci, direct: [], inventory: [], targets: [] },
                {
                  namespace: { _tag: "user" },
                  profileName: "kit",
                  sourceRegistrationId: brainId,
                  direct: [],
                  inventory: [],
                  targets: [],
                },
              ],
            },
          }));
          const before = yield* readState(options);

          const preview = yield* run(tack, ["project", "remove", "demo"]);
          expect(preview.exitCode).toBe(0);
          expect(preview.envelope).toMatchObject({
            applied: null,
            command: "project remove",
            plan: {
              kind: "project-removal-plan",
              version: 1,
              project: "demo",
              picks: [
                {
                  namespace: { _tag: "project", projectName: "demo" },
                  address: review(brainId),
                  decision: "include",
                },
              ],
              docsAttachments: [
                { projectName: "demo", sourceRegistrationId: brainId, name: "guide" },
              ],
              profileApplication: ci,
              removal: {
                cause: "project-removal",
                finalizeProject: true,
                scope: { _tag: "project", projectName: "demo" },
                mountActions: [{ action: "remove", evidence: { projectName: "demo" } }],
              },
            },
          });
          const plan = projectPlanOf(preview.envelope.plan);
          // `tools:lint` is on by default, so the project holds its link beside `brain:review`, and
          // the link of the guidance skill of `brain`.
          expect(
            plan.removal.actions.map(({ _tag, evidence }) => [_tag, evidence.address.name]),
          ).toEqual([
            ["remove", "brain-guidance-tk"],
            ["remove", "lint"],
            ["remove", "review"],
          ]);
          expect(plan.removal.actions[0]?.evidence.address).toEqual(
            generatedSkillAddress("brain-guidance-tk"),
          );
          expect(yield* readState(options)).toEqual(before);

          const applied = yield* run(tack, ["project", "remove", "demo", "--apply"]);
          expect(applied.exitCode).toBe(0);
          expect(applied.envelope).toMatchObject({
            applied: {
              kind: "project-removal-application",
              project: "demo",
              removal: { finalizedProject: true },
            },
          });
          for (const action of plan.removal.actions)
            expect(yield* fs.exists(action.destinationPath)).toBe(false);
          const after = yield* readState(options);
          expect(after.data.projects).toEqual([]);
          expect(managedMountsOf(after.data.links)).toEqual([]);
          // The worktree is the operator's: removal never touches it.
          expect(yield* fs.exists(repository)).toBe(true);
          // User-level intent belongs to no project and stays.
          expect(after.data.userChoices).toHaveLength(1);
          expect(after.data.profileApplications?.map((entry) => entry.profileName)).toEqual([
            "kit",
          ]);

          expect((yield* run(tack, ["project", "remove", "demo"])).envelope).toMatchObject({
            status: "failure",
            diagnostics: [{ code: "project-not-found" }],
          });
        }),
      ),
  );

  removalIt.effect(
    "keeps a project in removal until a blocked link settles, then finishes on a second apply",
    () =>
      withRemovalWorld(({ options, tack }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* deliverBrain(tack);
          const link = managedLinksOf((yield* readState(options)).data.links).find(
            (evidence) => evidence.target._tag === "project-root",
          );
          const preview = yield* run(tack, ["project", "remove", "demo"]);
          const destination = projectPlanOf(preview.envelope.plan).removal.actions[0]!
            .destinationPath;
          expect(link).toBeDefined();
          yield* fs.remove(destination);
          yield* fs.writeFileString(destination, "foreign\n");

          const blocked = yield* run(tack, ["project", "remove", "demo", "--apply"]);
          expect(blocked.exitCode).toBe(1);
          expect(blocked.envelope).toMatchObject({
            status: "partial",
            applied: { removal: { finalizedProject: false } },
          });
          expect(yield* fs.readFileString(destination)).toBe("foreign\n");
          expect((yield* readState(options)).data.projects).toMatchObject([
            { name: "demo", removalIntent: "project", roots: [] },
          ]);

          yield* fs.remove(destination);
          const finished = yield* run(tack, ["project", "remove", "demo", "--apply"]);
          expect(finished.exitCode).toBe(0);
          expect((yield* readState(options)).data.projects).toEqual([]);
        }),
      ),
  );
});
