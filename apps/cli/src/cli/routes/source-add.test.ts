import { skillText } from "#test/support/source-tree.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, PlatformError, Schema, Sink, Stdio, Stream } from "effect";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { mutateStateFixture, stateOptionsAt } from "#test/support/state-fixture.ts";
import { initializeState } from "../../services/state-store.ts";
import { registerSource } from "../../features/sources/source.ts";
import { enableAdapters } from "../../features/reconciliation/adapter.test-support.ts";
import { userResourcesSkillName } from "../../domain/generated/user-resources-skill.ts";
import { outsideRepositoryGit } from "#test/support/fake-git.ts";
import { Git } from "../../services/git.ts";
import { outcomeOf, routeOutcome } from "./route.test-support.ts";

/** The parts of a sync plan that name what it links. */
const DeliveryUnits = Schema.Struct({
  delivery: Schema.Struct({
    resources: Schema.Struct({
      units: Schema.Array(
        Schema.Struct({
          target: Schema.Struct({ _tag: Schema.String }),
          actions: Schema.Array(
            Schema.Struct({
              _tag: Schema.String,
              evidence: Schema.optionalKey(
                Schema.Struct({ address: Schema.Struct({ name: Schema.String }) }),
              ),
            }),
          ),
        }),
      ),
    }),
  }),
});
import { routes } from "#test/support/views.ts";

it.layer(LiveTestLayer)("source add route", (test) => {
  test.effect(
    "previews the state its apply initializes with no adapter when none is named for it",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "tack-source-add-" }),
        );
        const home = path.join(root, "home");
        const folder = path.join(root, "agent-setup");
        yield* fs.makeDirectory(home);
        yield* fs.makeDirectory(path.join(folder, "skills", "review"), { recursive: true });
        yield* fs.writeFileString(
          path.join(folder, "skills", "review", "SKILL.md"),
          skillText("review", { description: "Review a change.", body: "Review.\n" }),
        );
        const config = JSON.stringify({
          version: 1,
          name: "agent-setup",
          skills: [{ path: "skills" }],
        });
        // No `initialAdapters`: the new state would enable no adapter, and the preview says so.
        const preview = yield* routeOutcome(
          routes["source-add"].run(
            { _tag: "source-add", sourcePath: folder, apply: false, config },
            { homeDirectory: home },
          ),
        );
        const stateDirectory = path.join(home, ".tack");
        expect(preview.diagnostics).toEqual([
          {
            code: "state-initialization-planned",
            severity: "info",
            message: `Tack state does not exist yet: --apply initializes it at ${stateDirectory}; no agent harness folder was found in this home, so no adapter is enabled.`,
            details: { stateDirectory, enabledAdapters: [] },
          },
        ]);
        expect(yield* fs.exists(stateDirectory)).toBe(false);
      }),
  );

  test.effect(
    "previews registering a source with an unreadable skill on a new machine as partial",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "tack-source-add-" }),
        );
        const home = path.join(root, "home");
        const folder = path.join(root, "tools");
        yield* fs.makeDirectory(home);
        yield* fs.makeDirectory(path.join(folder, "skills", "review"), { recursive: true });
        yield* fs.writeFileString(
          path.join(folder, "tack.yaml"),
          "version: 1\nname: tools\nskills:\n  - path: skills\n",
        );
        // An unquoted colon in a description does not parse.
        yield* fs.writeFileString(
          path.join(folder, "skills", "review", "SKILL.md"),
          "---\nname: review\ndescription: Review it: now\n---\nReview.\n",
        );
        const preview = yield* routeOutcome(
          routes["source-add"].run(
            { _tag: "source-add", sourcePath: folder, apply: false },
            { homeDirectory: home },
          ),
        );
        expect(preview).toMatchObject({
          classification: "partial",
          diagnostics: [
            {
              severity: "error",
              details: { file: path.join(folder, "skills", "review", "SKILL.md") },
            },
            { code: "state-initialization-planned" },
          ],
          plan: { kind: "source-registration-plan", name: "tools", alreadyRegistered: false },
        });
        expect(yield* fs.exists(path.join(home, ".tack"))).toBe(false);
      }),
  );
  test.effect("refuses a --config - whose standard input cannot be read", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "tack-source-add-" });
      const failing = Stdio.make({
        args: Effect.succeed([]),
        stdin: Stream.fail(
          PlatformError.systemError({
            _tag: "Unknown",
            module: "Stdio",
            method: "stdin",
            description: "the pipe closed",
          }),
        ),
        stdout: () => Sink.drain,
        stderr: () => Sink.drain,
      });
      const error = yield* Effect.flip(
        routeOutcome(
          routes["source-add"].run(
            { _tag: "source-add", sourcePath: root, apply: false, config: "-" },
            { homeDirectory: root },
          ),
        ),
      ).pipe(Effect.provideService(Stdio.Stdio, failing));
      expect(error).toMatchObject({
        _tag: "SourceAddRequestError",
        code: "config-unreadable",
        message: expect.stringContaining(
          "Tack could not read the --config declaration from standard input: ",
        ),
      });
    }),
  );

  test.effect(
    "previews and applies the new source's links in every project and for the user, and no other",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "tack-source-add-" }),
        );
        const home = path.join(root, "home");
        const project = path.join(root, "project");
        yield* fs.makeDirectory(home);
        yield* fs.makeDirectory(project);
        const writeSource = (name: string, tack: ReadonlyArray<string>) =>
          Effect.gen(function* () {
            const folder = path.join(root, name);
            yield* fs.makeDirectory(path.join(folder, "skills", `${name}-skill`), {
              recursive: true,
            });
            yield* fs.writeFileString(
              path.join(folder, "tack.yaml"),
              `version: 1\nname: ${name}\nskills:\n  - path: skills\n`,
            );
            yield* fs.writeFileString(
              path.join(folder, "skills", `${name}-skill`, "SKILL.md"),
              skillText(`${name}-skill`, { description: name, tack, body: "" }),
            );
            return folder;
          });
        // The earlier source's skill is selected for the project but not linked yet.
        const earlier = yield* writeSource("earlier", []);
        const added = yield* writeSource("added", ["user-activation: default"]);
        const options = stateOptionsAt(path.join(root, "state"), home);
        yield* initializeState(options);
        yield* registerSource(options, { sourcePath: earlier });
        yield* enableAdapters(options, ["codex"]);
        yield* mutateStateFixture(options, (state) => ({
          ...state,
          data: {
            ...state.data,
            projects: [
              { name: "demo", gitCommonDirectory: path.join(root, "git"), roots: [project] },
            ],
          },
        }));
        // The run starts outside every repository, so the next step names no project to register.
        const run = (apply: boolean) =>
          outcomeOf(
            routes["source-add"].run({ _tag: "source-add", sourcePath: added, apply }, options),
          ).pipe(Effect.provideService(Git, outsideRepositoryGit));
        // What a payload's delivery links: the plan of a preview, or the plan an application ran.
        const links = (payload: unknown) =>
          Schema.decodeUnknownSync(DeliveryUnits)(payload).delivery.resources.units.flatMap(
            (unit) =>
              unit.actions.flatMap((action) =>
                action._tag === "link-create"
                  ? [`${unit.target._tag} ${action.evidence?.address.name}`]
                  : [],
              ),
          );
        // The project leaves the skill to the user's link, and the new source declares no guidance,
        // so the user gets its skill and the resources skill that lists it, and no guidance skill.
        const expected = [`user added-skill`, `user ${userResourcesSkillName}`];

        const preview = yield* run(false);
        expect(preview.classification).toBe("success");
        expect(preview.applied).toBeUndefined();
        expect(links(preview.plan)).toEqual(expected);
        expect(yield* fs.exists(path.join(home, ".agents", "skills"))).toBe(false);

        const applied = yield* run(true);
        expect(applied).toMatchObject({
          classification: "success",
          applied: { kind: "source-registration", alreadyRegistered: false },
        });
        expect(links(applied.applied)).toEqual(expected);
        expect(yield* fs.exists(path.join(home, ".agents", "skills", "added-skill"))).toBe(true);
        expect(yield* fs.exists(path.join(project, ".agents", "skills", "earlier-skill"))).toBe(
          false,
        );
        // Applying again delivers what is still missing, which is nothing.
        expect(links((yield* run(false)).plan)).toEqual([]);
      }),
  );

  test.effect("registers a source with no adapter enabled, warns and names how to enable one", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.realPath(
        yield* fs.makeTempDirectoryScoped({ prefix: "tack-source-add-" }),
      );
      const home = path.join(root, "home");
      const folder = path.join(root, "tools");
      yield* fs.makeDirectory(home);
      yield* fs.makeDirectory(path.join(folder, "skills", "review"), { recursive: true });
      yield* fs.writeFileString(
        path.join(folder, "tack.yaml"),
        "version: 1\nname: tools\nskills:\n  - path: skills\n",
      );
      yield* fs.writeFileString(
        path.join(folder, "skills", "review", "SKILL.md"),
        skillText("review", {
          description: "Review.",
          tack: ["user-activation: default"],
          body: "",
        }),
      );
      const options = stateOptionsAt(path.join(root, "state"), home);
      yield* initializeState(options);
      const run = outcomeOf(
        routes["source-add"].run({ _tag: "source-add", sourcePath: folder, apply: true }, options),
      ).pipe(Effect.provideService(Git, outsideRepositoryGit));
      expect(yield* run).toMatchObject({
        classification: "success",
        diagnostics: [{ code: "no-adapters-enabled", severity: "warning" }],
        applied: { kind: "source-registration", alreadyRegistered: false },
        next: [
          ["tack", "adapter", "enable", "claude"],
          ["tack", "project", "add", "NAME", "--repository-cwd", "PATH"],
        ],
      });

      // Another warning of the same delivery keeps the result partial.
      const missing = path.join(root, "missing");
      yield* mutateStateFixture(options, (state) => ({
        ...state,
        data: {
          ...state.data,
          projects: [
            { name: "demo", gitCommonDirectory: path.join(root, "git"), roots: [missing] },
          ],
        },
      }));
      const withProblem = yield* run;
      expect(withProblem.classification).toBe("partial");
      expect(withProblem.diagnostics.map(({ code }) => code)).toEqual([
        "root-missing",
        "no-adapters-enabled",
      ]);
    }),
  );
});
