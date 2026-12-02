import { skillText } from "#test/support/source-tree.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { mutateStateFixture, stateOptionsAt } from "#test/support/state-fixture.ts";
import { initializeState, type StateOptions } from "../../services/state-store.ts";
import { attachDocs } from "@tackup/extension-docs/docs";
import { enableAdapters } from "./agent.test-support.ts";
import { registerSource } from "../sources/source.ts";
import { runSyncCommand } from "./sync-command.ts";
import { projectSourcesSkillName } from "../../domain/generated/sources-skill.ts";

it.layer(LiveTestLayer)("combined sync", (test) => {
  test.effect("previews and applies resource links and docs mounts under one selector", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "tack-sync-" }));
      const home = path.join(root, "home");
      const project = path.join(root, "project");
      const source = path.join(root, "source");
      yield* fs.makeDirectory(home);
      yield* fs.makeDirectory(project);
      yield* fs.makeDirectory(path.join(source, "skills", "review"), { recursive: true });
      yield* fs.makeDirectory(path.join(source, "knowledge"));
      yield* fs.writeFileString(
        path.join(source, "tack.yaml"),
        "version: 1\nname: source\nskills:\n  - path: skills\ndocs:\n  - name: handbook\n    path: knowledge\n",
      );
      yield* fs.writeFileString(
        path.join(source, "skills", "review", "SKILL.md"),
        skillText("review", { description: "Review", tack: ["activation: default"], body: "" }),
      );
      yield* fs.writeFileString(path.join(source, "knowledge", "start.md"), "# Start\n");
      const options: StateOptions = stateOptionsAt(path.join(root, "state"), home);
      yield* initializeState(options);
      yield* mutateStateFixture(options, (state) => ({
        ...state,
        data: {
          ...state.data,
          enabledExtensions: ["docs"],
          projects: [
            { name: "demo", gitCommonDirectory: path.join(root, "git"), roots: [project] },
          ],
        },
      }));
      yield* registerSource(options, { sourcePath: source });
      yield* attachDocs(options, { projectName: "demo" }, { reference: "handbook" });
      yield* enableAdapters(options, ["codex"]);
      const request = {
        apply: false,
        cwd: project,
        selector: { _tag: "project" as const, projectName: "demo" },
        includeOptional: false,
        noDocs: false,
      };
      const preview = yield* runSyncCommand(options, request);
      expect(
        preview.plan.resources?.plan.units
          .flatMap((unit) => unit.actions)
          .some((action) => {
            return action._tag === "link-create";
          }),
      ).toBe(true);
      expect(
        preview.plan.mounts
          .flatMap((entry) => entry.actions)
          .some((action) => action.action === "create"),
      ).toBe(true);
      const docsPath = preview.plan.mounts
        .flatMap((entry) => entry.actions)
        .find((action) => action.action === "create")?.evidence.destinationPath;
      expect(docsPath).toBeDefined();
      if (docsPath === undefined) throw new Error("Expected a docs mount action.");
      expect(yield* fs.exists(path.join(project, ".agents", "skills", "review"))).toBe(false);
      expect(yield* fs.exists(docsPath)).toBe(false);
      const applied = yield* runSyncCommand(options, { ...request, apply: true });
      expect(applied.applied?.mounts.length).toBe(1);
      expect(yield* fs.readLink(path.join(project, ".agents", "skills", "review"))).toBeDefined();
      expect(yield* fs.readLink(docsPath)).toBeDefined();
      const again = yield* runSyncCommand(options, { ...request, apply: true });
      expect(
        again.plan.mounts
          .flatMap((entry) => entry.actions)
          .every((action) => action.action === "keep"),
      ).toBe(true);
      const docsOnly = yield* runSyncCommand(options, {
        ...request,
        adapterOverride: [],
        apply: false,
      });
      expect(docsOnly.plan.resources).toBeUndefined();
      const linksOnly = yield* runSyncCommand(options, { ...request, noDocs: true });
      expect(linksOnly.plan.mounts).toEqual([]);

      // A docs mount that owes its removal is reported for the synced project, unless docs are left out.
      yield* mutateStateFixture(options, (state) => ({
        ...state,
        data: {
          ...state.data,
          links: state.data.links.map((record) =>
            record.delivery._tag === "mount"
              ? { ...record, removal: { cause: "clean" as const } }
              : record,
          ),
        },
      }));
      const owed = yield* runSyncCommand(options, request);
      expect(owed.plan.pendingRemovals.map((pending) => pending.destinationPath)).toEqual([
        docsPath,
      ]);
      expect(
        (yield* runSyncCommand(options, { ...request, noDocs: true })).plan.pendingRemovals,
      ).toEqual([]);
    }).pipe(Effect.scoped),
  );

  test.effect("plans only the named source's links, docs mounts, owed removals and causes", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "tack-sync-" }));
      const home = path.join(root, "home");
      const project = path.join(root, "project");
      yield* fs.makeDirectory(home);
      yield* fs.makeDirectory(project);
      const writeSource = (name: string, activation = "default") =>
        Effect.gen(function* () {
          const source = path.join(root, name);
          yield* fs.makeDirectory(path.join(source, "skills", `${name}-skill`), {
            recursive: true,
          });
          yield* fs.makeDirectory(path.join(source, "knowledge"));
          yield* fs.writeFileString(
            path.join(source, "tack.yaml"),
            `version: 1\nname: ${name}\nskills:\n  - path: skills\ndocs:\n  - name: ${name}-docs\n    path: knowledge\n`,
          );
          yield* fs.writeFileString(
            path.join(source, "skills", `${name}-skill`, "SKILL.md"),
            skillText(`${name}-skill`, {
              description: name,
              tack: [`activation: ${activation}`],
              body: "",
            }),
          );
          yield* fs.writeFileString(path.join(source, "knowledge", "start.md"), "# Start\n");
          return source;
        });
      const first = yield* writeSource("first");
      const second = yield* writeSource("second");
      // A source the project selects nothing of.
      const idle = yield* writeSource("idle", "opt-in");
      // A skill of the second source that no longer validates is quarantined.
      yield* fs.makeDirectory(path.join(second, "skills", "broken"));
      yield* fs.writeFileString(
        path.join(second, "skills", "broken", "SKILL.md"),
        "no frontmatter\n",
      );
      const options: StateOptions = stateOptionsAt(path.join(root, "state"), home);
      yield* initializeState(options);
      yield* mutateStateFixture(options, (state) => ({
        ...state,
        data: {
          ...state.data,
          enabledExtensions: ["docs"],
          projects: [
            { name: "demo", gitCommonDirectory: path.join(root, "git"), roots: [project] },
          ],
        },
      }));
      const firstId = (yield* registerSource(options, { sourcePath: first })).registration.id;
      yield* registerSource(options, { sourcePath: second });
      yield* registerSource(options, { sourcePath: idle });
      yield* attachDocs(options, { projectName: "demo" }, { reference: "first-docs" });
      yield* attachDocs(options, { projectName: "demo" }, { reference: "second-docs" });
      const everySource = {
        apply: false,
        cwd: project,
        selector: { _tag: "project" as const, projectName: "demo" },
        includeOptional: false,
        noDocs: false,
      };
      const request = { ...everySource, source: "first" };
      const linked = (plan: Effect.Success<ReturnType<typeof runSyncCommand>>["plan"]) =>
        plan.resources?.plan.units.flatMap((unit) =>
          unit.actions.flatMap((action) =>
            action._tag === "link-create" ? [action.evidence.address.name] : [],
          ),
        );
      const mounted = (plan: Effect.Success<ReturnType<typeof runSyncCommand>>["plan"]) =>
        plan.mounts
          .flatMap((entry) => entry.actions.map((action) => action.evidence.resource.name))
          .toSorted();
      const causes = (plan: Effect.Success<ReturnType<typeof runSyncCommand>>["plan"]) =>
        plan.resources?.causes.map((cause) => cause.code);

      // With no agent enabled, a source whose resources the project selects is not delivered.
      for (const [source, missing] of [
        ["first", ["no-adapters-enabled"]],
        ["idle", []],
      ] as const)
        expect(causes((yield* runSyncCommand(options, { ...request, source })).plan)).toEqual(
          missing,
        );
      yield* enableAdapters(options, ["codex"]);

      const whole = yield* runSyncCommand(options, everySource);
      expect(linked(whole.plan)).toEqual(["first-skill", "second-skill", projectSourcesSkillName]);
      expect(mounted(whole.plan)).toEqual(["first-docs", "second-docs"]);
      expect(causes(whole.plan)).toEqual(["catalog-quarantined"]);

      const preview = yield* runSyncCommand(options, request);
      expect(linked(preview.plan)).toEqual(["first-skill", projectSourcesSkillName]);
      expect(mounted(preview.plan)).toEqual(["first-docs"]);
      expect(causes(preview.plan)).toEqual([]);

      yield* runSyncCommand(options, { ...request, apply: true });
      const skills = path.join(project, ".agents", "skills");
      expect(yield* fs.exists(path.join(skills, "first-skill"))).toBe(true);
      expect(yield* fs.exists(path.join(skills, "second-skill"))).toBe(false);
      const after = yield* runSyncCommand(options, { ...request, source: "second" });
      expect(linked(after.plan)).toEqual(["second-skill"]);
      expect(mounted(after.plan)).toEqual(["second-docs"]);

      // Each source owes the removal of its docs mount; only the named source's is reported.
      yield* runSyncCommand(options, { ...everySource, apply: true });
      yield* mutateStateFixture(options, (state) => ({
        ...state,
        data: {
          ...state.data,
          links: state.data.links.map((record) =>
            record.delivery._tag === "mount"
              ? { ...record, removal: { cause: "clean" as const } }
              : record,
          ),
        },
      }));
      const owed = yield* runSyncCommand(options, request);
      expect(owed.plan.pendingRemovals.map((pending) => pending.evidence.resource.name)).toEqual([
        "first-docs",
      ]);

      const unknown = yield* Effect.flip(
        runSyncCommand(options, { ...request, source: "missing" }),
      );
      expect(unknown).toMatchObject({ _tag: "SourceReferenceError", code: "source-not-found" });

      // Excluded and detached, the first source leaves the project's sources skill, which still holds
      // its link: a sync of that source rewrites the sources skill, and a sync of another does not.
      yield* mutateStateFixture(options, (state) => ({
        ...state,
        data: {
          ...state.data,
          projects: state.data.projects.map((entry) => ({
            ...entry,
            ...(entry.extensions?.docs === undefined
              ? {}
              : {
                  extensions: {
                    ...entry.extensions,
                    docs: {
                      ...entry.extensions.docs,
                      attachments: entry.extensions.docs.attachments.filter(
                        (attachment) => attachment.sourceRegistrationId !== firstId,
                      ),
                    },
                  },
                }),
            choices: [
              {
                address: { kind: "skill", name: "first-skill", sourceRegistrationId: firstId },
                decision: "exclude",
              },
            ],
          })),
        },
      }));
      const excluded = yield* runSyncCommand(options, request);
      expect(excluded.plan.sourcesSkills.map((report) => report.state)).toEqual(["stale"]);
      expect(
        (yield* runSyncCommand(options, { ...request, source: "idle" })).plan.sourcesSkills,
      ).toEqual([]);
    }).pipe(Effect.scoped),
  );
});
