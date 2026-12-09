import { expect, it } from "@effect/vitest";
import { Effect, Path } from "effect";
import { expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { runGit } from "#test/support/git.ts";
import { declare, seedSource, skillText } from "#test/support/source-tree.ts";
import { hostTack, withTackWorld, type TackWorld } from "#test/support/tack-world.ts";

/** The `root-source-unregistered` warnings of a `project add` preview of the world's project. */
const rootWarnings = (fixture: TackWorld) =>
  hostTack(fixture, ["project", "add", "workspace"]).pipe(
    Effect.map((run) =>
      expectSuccess(run).diagnostics.filter(({ code }) => code === "root-source-unregistered"),
    ),
  );

it.layer(LiveTestLayer)("a project root that declares a source", (projectIt) => {
  projectIt.effect(
    "warns until the root's tack.yaml or another clone of it is registered, and still succeeds",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "claude", "--apply"]));
          expect(yield* rootWarnings(fixture)).toEqual([]);

          // A tack.yaml that is not a valid source still warns: registering it names what to fix.
          yield* seedSource(fixture.primaryRoot, { "tack.yaml": "version: 1\nname: [app\n" });
          expect(yield* rootWarnings(fixture)).toHaveLength(1);

          const files = {
            "tack.yaml": declare("app", "skills: [{path: skills}]"),
            "skills/app-skill/SKILL.md": skillText("app-skill"),
          };
          yield* seedSource(fixture.primaryRoot, files);
          expect(yield* rootWarnings(fixture)).toEqual([
            expect.objectContaining({
              severity: "warning",
              details: {
                subject: { projectName: "workspace", root: fixture.primaryRoot },
                next: ["tack", "source", "add", fixture.primaryRoot],
              },
            }),
          ]);

          // Another clone of the same source, registered elsewhere, already supplies it.
          const other = yield* seedSource(
            path.join(path.dirname(fixture.sourceDirectory), "app-clone"),
            files,
          );
          expectSuccess(yield* hostTack(fixture, ["source", "add", other, "--apply"]));
          expect(yield* rootWarnings(fixture)).toEqual([]);
          expectSuccess(yield* hostTack(fixture, ["source", "remove", other, "--apply"]));

          expectSuccess(yield* hostTack(fixture, ["source", "add", ".", "--apply"]));
          expect(yield* rootWarnings(fixture)).toEqual([]);
        }),
      ),
  );

  projectIt.effect("names the main clone to register, not a worktree that sorts before it", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "claude", "--apply"]));
        yield* seedSource(fixture.primaryRoot, {
          "tack.yaml": declare("app", "skills: [{path: skills}]"),
          "skills/app-skill/SKILL.md": skillText("app-skill"),
        });
        yield* runGit(fixture.primaryRoot, ["add", "tack.yaml", "skills"]);
        yield* runGit(fixture.primaryRoot, ["commit", "-m", "Declare the source"]);
        // Every worktree holds the same tack.yaml; this one sorts before the main clone.
        const worktree = path.join(path.dirname(fixture.primaryRoot), "a-worktree");
        yield* runGit(fixture.primaryRoot, ["worktree", "add", worktree]);
        expectSuccess(yield* hostTack(fixture, ["project", "refresh", "--apply"]));

        expect(yield* rootWarnings(fixture)).toEqual([
          expect.objectContaining({
            details: {
              subject: { projectName: "workspace", root: fixture.primaryRoot },
              next: ["tack", "source", "add", fixture.primaryRoot],
            },
          }),
        ]);

        // A bare repository has no main clone, so its first worktree is the one named.
        yield* runGit(fixture.primaryRoot, ["push", "origin", "HEAD"]);
        const bare = path.join(path.dirname(fixture.primaryRoot), "remote.git");
        const bareWorktree = path.join(path.dirname(fixture.primaryRoot), "bare-worktree");
        yield* runGit(bare, ["worktree", "add", bareWorktree]);
        const bareRun = expectSuccess(
          yield* hostTack(fixture, ["project", "add", "bare-app"], bareWorktree),
        );
        expect(
          bareRun.diagnostics.filter(({ code }) => code === "root-source-unregistered"),
        ).toEqual([
          expect.objectContaining({
            details: expect.objectContaining({
              subject: { projectName: "bare-app", root: bareWorktree },
            }),
          }),
        ]);
      }),
    ),
  );
});
