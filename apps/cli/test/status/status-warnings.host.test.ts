import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { decodeEnvelope, expectSuccess } from "#test/support/envelope.ts";
import { fakeGit, notARepositoryError } from "#test/support/fake-git.ts";
import { runHost } from "#test/support/host-runner.ts";
import { runGit } from "#test/support/git.ts";
import { Git, type GitService } from "../../src/services/git.ts";
import { GitLive } from "../../src/platform/git/git.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { addShadowingSources, hostTack, withTackWorld } from "#test/support/tack-world.ts";

/** The setup warnings of `status --project workspace`, which must still succeed. */
const statusWarnings = (fixture: Parameters<typeof hostTack>[0]) =>
  hostTack(fixture, ["status", "--project", "workspace"]).pipe(
    Effect.map((run) =>
      expectSuccess(run).diagnostics.filter(({ severity }) => severity === "warning"),
    ),
  );

it.layer(LiveTestLayer)("the setup warnings of status", (statusIt) => {
  statusIt.effect("asks path by path when Git refuses a root's question, and never guesses", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "claude", "--apply"]));
        expectSuccess(yield* hostTack(fixture, ["sync", "--all", "--apply"]));
        // Git refuses the question as a whole, as for a path beyond a folder link, and then
        // answers `valid` alone, ignoring nothing, and refuses `source-guidance-tk` again.
        const git = {
          ...fakeGit(`${fixture.primaryRoot}/.git`, [{ path: fixture.primaryRoot }]),
          ignoredOrTracked: (cwd: string, paths: ReadonlyArray<string>) =>
            paths.length === 1 && paths[0] === ".claude/skills/valid"
              ? Effect.succeed([])
              : Effect.fail(
                  notARepositoryError(cwd, ["check-ignore", "--no-index", "--", ...paths]),
                ),
        } satisfies GitService;
        const { stdout } = yield* runHost({
          args: [
            "--json",
            "--state-dir",
            fixture.stateDirectory,
            "status",
            "--project",
            "workspace",
          ],
          git,
          env: { HOME: fixture.homeDirectory },
        });
        const envelope = decodeEnvelope(stdout);
        expect(envelope.classification).toBe("success");
        expect(
          envelope.diagnostics
            .filter(({ code }) => code === "link-not-ignored")
            .map(({ details }) => details),
        ).toEqual([
          expect.objectContaining({
            subject: { lines: ["/.claude/skills/valid"], projectName: "workspace" },
          }),
        ]);
      }),
    ),
  );

  statusIt.effect("reads a non-ASCII path Git ignores as the path asked", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* fileSystem.realPath(
        yield* fileSystem.makeTempDirectoryScoped({ prefix: "tack-ignore-" }),
      );
      yield* runGit(root, ["init", "-q"]);
      yield* fileSystem.writeFileString(`${root}/.gitignore`, "/documentación/\n");
      const git = yield* Git;
      expect(yield* git.ignoredOrTracked(root, ["documentación/", "notes/"])).toEqual([
        "documentación/",
      ]);
    }).pipe(Effect.provide(GitLive)),
  );

  statusIt.effect(
    "names shadowed resources, unmatched projects and links Git does not ignore",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          yield* addShadowingSources(fixture);
          expectSuccess(yield* hostTack(fixture, ["sync", "--all", "--apply"]));
          // The skill and agent the two sources share are errors; the warnings stand beside them.
          const status = decodeEnvelope(
            (yield* hostTack(fixture, ["status", "--project", "workspace"])).stdout,
          );
          expect(
            status.diagnostics
              .filter(({ severity }) => severity === "error")
              .map(({ code }) => code),
          ).toEqual(["resource-name-taken", "resource-name-taken"]);
          const warnings = status.diagnostics.filter(({ severity }) => severity === "warning");
          expect(warnings.map(({ code }) => code)).toEqual([
            "link-not-ignored",
            "projects-unmatched",
            "resource-shadowed",
            "resource-shadowed",
          ]);
          expect(warnings[0]).toMatchObject({
            details: {
              subject: {
                projectName: "workspace",
                lines: expect.arrayContaining([
                  "/.agents/skills/review",
                  "/.claude/agents/reviewer.md",
                ]),
              },
            },
          });
        }),
      ),
  );

  statusIt.effect("leaves out a link the project committed, which is its choice", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "claude", "--apply"]));
        expectSuccess(yield* hostTack(fixture, ["sync", "--all", "--apply"]));
        const linesOf = Effect.map(statusWarnings(fixture), ([unignored]) => unignored?.details);
        expect(yield* linesOf).toMatchObject({
          subject: { lines: ["/.claude/skills/source-guidance-tk", "/.claude/skills/valid"] },
        });
        yield* runGit(fixture.primaryRoot, ["add", ".claude/skills/valid"]);
        yield* runGit(fixture.primaryRoot, ["commit", "-q", "-m", "Commit a link"]);
        expect(yield* linesOf).toMatchObject({
          subject: { lines: ["/.claude/skills/source-guidance-tk"] },
        });
      }),
    ),
  );

  statusIt.effect("warns nothing once .gitignore holds the lines the warning printed", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "claude", "--apply"]));
        expectSuccess(yield* hostTack(fixture, ["sync", "--all", "--apply"]));
        const [unignored] = yield* statusWarnings(fixture);
        const { lines } = Schema.decodeUnknownSync(
          Schema.Struct({ subject: Schema.Struct({ lines: Schema.Array(Schema.String) }) }),
        )(unignored?.details).subject;
        yield* fileSystem.writeFileString(
          path.join(fixture.primaryRoot, ".gitignore"),
          `${lines.join("\n")}\n`,
        );
        expect(yield* statusWarnings(fixture)).toEqual([]);
      }),
    ),
  );
});
