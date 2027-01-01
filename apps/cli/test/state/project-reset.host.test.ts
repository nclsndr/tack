import { isMinimalRecoveryState } from "../../src/features/removal/removal-apply.ts";
import { pendingRemovalsOf } from "../../src/domain/links/link-record-schema.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { decodeState } from "../../src/domain/state/state-codec.ts";
import { managedLinkDestinationPath } from "../../src/domain/adapters/adapter-layout.ts";
import { flat, hostTack, humanTack, withTackWorld } from "#test/support/tack-world.ts";
import { hintsIn } from "#test/support/hints.ts";
import { decodeEnvelope, expectPartial, expectSuccess } from "#test/support/envelope.ts";

const reconcile = (selector: ReadonlyArray<string>) => ["sync", ...selector, "--apply"];

it.layer(LiveTestLayer)("project reset and retry", (resetIt) => {
  resetIt.effect(
    "fully resets all managed targets while preserving operator-owned content and directories",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          expectSuccess(
            yield* hostTack(fixture, ["adapter", "enable", "cursor", "codex", "--apply"]),
          );
          // Picked for the user after the project sync, so the project keeps the link it made.
          expectSuccess(yield* hostTack(fixture, reconcile(["--project", "workspace"])));
          expectSuccess(
            yield* hostTack(fixture, ["pick", "include", "source:skill:valid", "--user"]),
          );
          expectSuccess(yield* hostTack(fixture, reconcile(["--user"])));

          const managedDestinations = [
            path.join(fixture.primaryRoot, ".agents", "skills", "valid"),
            path.join(fixture.primaryRoot, ".cursor", "skills", "valid"),
            path.join(fixture.homeDirectory, ".agents", "skills", "valid"),
            path.join(fixture.homeDirectory, ".cursor", "skills", "valid"),
          ];
          const destinationDirectories = managedDestinations.map((destination) =>
            path.dirname(destination),
          );
          const sentinels = destinationDirectories.map((directory, index) =>
            path.join(directory, `operator-${index}.txt`),
          );
          yield* Effect.forEach(sentinels, (sentinel) =>
            fileSystem.writeFileString(sentinel, "operator content\n"),
          );
          const dotenvPath = path.join(fixture.stateDirectory, ".env");
          const statePath = path.join(fixture.stateDirectory, "state.json");
          const sourceSkillPath = path.join(fixture.sourceDirectory, "skills", "valid", "SKILL.md");
          yield* fileSystem.writeFileString(dotenvPath, "TACK_TOKEN=operator-value\n");
          const sourceBefore = yield* fileSystem.readFileString(sourceSkillPath);
          const beforeDryRun = yield* fileSystem.readFileString(statePath);
          const historyPath = path.join(
            fixture.stateDirectory,
            "extensions/scripts/history/retained.json",
          );
          yield* fileSystem.makeDirectory(path.dirname(historyPath), { recursive: true });
          yield* fileSystem.writeFileString(historyPath, "retained run evidence");

          const dryRun = expectSuccess(yield* hostTack(fixture, ["state", "reset"]));
          expect(yield* fileSystem.readFileString(statePath)).toBe(beforeDryRun);
          expect(yield* fileSystem.readFileString(historyPath)).toBe("retained run evidence");
          expect(
            yield* Effect.forEach(managedDestinations, (destination) =>
              fileSystem.exists(destination),
            ),
          ).toEqual([true, true, true, true]);
          const applied = expectSuccess(yield* hostTack(fixture, ["state", "reset", "--apply"]));
          expect(applied.plan).toEqual(dryRun.plan);
          expect(yield* fileSystem.exists(historyPath)).toBe(false);
          expect(yield* fileSystem.exists(statePath)).toBe(false);
          expect(
            yield* Effect.forEach(managedDestinations, (destination) =>
              fileSystem.exists(destination),
            ),
          ).toEqual([false, false, false, false]);
          expect(
            yield* Effect.forEach(destinationDirectories, (directory) =>
              fileSystem.exists(directory),
            ),
          ).toEqual([true, true, true, true]);
          expect(
            yield* Effect.forEach(sentinels, (sentinel) => fileSystem.readFileString(sentinel)),
          ).toEqual([
            "operator content\n",
            "operator content\n",
            "operator content\n",
            "operator content\n",
          ]);
          expect(yield* fileSystem.readFileString(dotenvPath)).toBe("TACK_TOKEN=operator-value\n");
          expect(yield* fileSystem.readFileString(sourceSkillPath)).toBe(sourceBefore);

          for (const selector of [["--project", "workspace"], ["--user"]] as const) {
            const invalid = yield* hostTack(fixture, ["state", "reset", ...selector]);
            expect(invalid.exitCode).toBe(ChildProcessSpawner.ExitCode(2));
            expect(decodeEnvelope(invalid.stdout)).toMatchObject({
              classification: "invalid-invocation",
              status: "failure",
            });
          }
        }),
      ),
    { timeout: 20_000 },
  );

  resetIt.effect.each([
    { selector: ["--all"], deletes: true },
    { selector: ["--project", "workspace"], deletes: true },
    // The link still owed is in the project, so a retry for the user leaves the state.
    { selector: ["--user"], deletes: false },
  ])(
    "a retry of an unfinished reset with $selector says whether it deletes the state",
    ({ selector, deletes }) =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const link = `${fixture.primaryRoot}/.agents/skills/valid`;
          const statePath = `${fixture.stateDirectory}/state.json`;
          const sentence = "Tack state is deleted once all this cleanup settles.";
          expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "codex", "--apply"]));
          expectSuccess(yield* hostTack(fixture, reconcile(["--project", "workspace"])));
          const retry = ["state", "clean", "--pending", ...selector];
          // Before the reset, the state holds more than removals owed.
          expect(expectSuccess(yield* hostTack(fixture, retry)).plan).not.toHaveProperty(
            "deletesState",
          );
          yield* fileSystem.remove(link);
          yield* fileSystem.writeFileString(link, "mine");
          expectPartial(yield* hostTack(fixture, ["state", "reset", "--apply"]));
          // A link that is still blocked counts: the state goes once it settles too.
          const blocked = decodeEnvelope((yield* hostTack(fixture, retry)).stdout).plan;
          expect(blocked).toHaveProperty("scope");
          expect(Object.hasOwn(Object(blocked), "deletesState")).toBe(deletes);
          yield* fileSystem.remove(link);

          const { plan } = expectSuccess(yield* hostTack(fixture, retry));
          const text = flat(yield* humanTack(fixture, retry));
          const { applied } = expectSuccess(yield* hostTack(fixture, [...retry, "--apply"]));

          expect(plan).toHaveProperty("scope");
          expect(Object.hasOwn(Object(plan), "deletesState")).toBe(deletes);
          expect(text.includes(sentence)).toBe(deletes);
          expect(Object.hasOwn(Object(applied), "stateDeleted")).toBe(deletes);
          expect(yield* fileSystem.exists(statePath)).toBe(deletes === false);
        }),
      ),
  );

  resetIt.effect("names the --apply of a reset that has only the state to delete", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        // No adapter is enabled, so the world holds no link.
        const { plan, next } = expectSuccess(yield* hostTack(fixture, ["state", "reset"]));
        expect(plan).toMatchObject({ actions: [], deletesState: true });
        expect(next).toEqual(["tack state reset --apply"]);
        expect(hintsIn(yield* humanTack(fixture, ["state", "reset"]))).toEqual(next);
      }),
    ),
  );

  resetIt.effect(
    "retains only foreign-safe recovery evidence and converges through explicit retry",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "codex", "--apply"]));
          // Picked for the user after the project sync, so the project keeps the link it made.
          expectSuccess(yield* hostTack(fixture, reconcile(["--project", "workspace"])));
          expectSuccess(
            yield* hostTack(fixture, ["pick", "include", "source:skill:valid", "--user"]),
          );
          expectSuccess(yield* hostTack(fixture, reconcile(["--user"])));
          const projectDestination = path.join(fixture.primaryRoot, ".agents", "skills", "valid");
          const userDestination = path.join(fixture.homeDirectory, ".agents", "skills", "valid");
          const foreignTarget = path.join(path.dirname(fixture.stateDirectory), "foreign");
          yield* fileSystem.makeDirectory(foreignTarget, { recursive: true });
          yield* fileSystem.remove(projectDestination);
          yield* fileSystem.symlink(
            path.relative(path.dirname(projectDestination), foreignTarget),
            projectDestination,
          );
          const statePath = path.join(fixture.stateDirectory, "state.json");
          const historyPath = path.join(
            fixture.stateDirectory,
            "extensions/scripts/history/retained.json",
          );
          yield* fileSystem.makeDirectory(path.dirname(historyPath), { recursive: true });
          yield* fileSystem.writeFileString(historyPath, "retained run evidence");
          const dryRun = expectPartial(yield* hostTack(fixture, ["state", "reset"]));
          const applied = expectPartial(yield* hostTack(fixture, ["state", "reset", "--apply"]));
          expect(applied.plan).toEqual(dryRun.plan);
          expect(yield* fileSystem.exists(userDestination)).toBe(false);
          expect(yield* fileSystem.readLink(projectDestination)).toBe(
            path.relative(path.dirname(projectDestination), foreignTarget),
          );
          const persistedRecovery = JSON.parse(yield* fileSystem.readFileString(statePath));
          const recovery = yield* decodeState(persistedRecovery);
          expect(persistedRecovery).toMatchObject({
            format: 1,
            data: {
              links: [
                {
                  delivery: { _tag: "harness", adapter: "codex" },
                  destinationPath: projectDestination,
                  target: {
                    _tag: "project-root",
                    projectName: "workspace",
                    canonicalPath: fixture.primaryRoot,
                  },
                  pendingOnly: true,
                  removal: { cause: "reset", lastResult: { _tag: "blocked" } },
                },
              ],
            },
          });
          expect(persistedRecovery.data.links).toHaveLength(1);
          expect(isMinimalRecoveryState(recovery)).toBe(true);
          expect(yield* fileSystem.readFileString(historyPath)).toBe("retained run evidence");
          expect(
            pendingRemovalsOf(recovery.data.links).map((pending) =>
              managedLinkDestinationPath(pending.evidence),
            ),
          ).toEqual([projectDestination]);

          const stillBlocked = expectPartial(
            yield* hostTack(fixture, [
              "state",
              "clean",
              "--pending",
              "--project",
              "workspace",
              "--apply",
            ]),
          );
          expect(stillBlocked.applied).toMatchObject({
            actions: [{ _tag: "skipped" }],
          });
          expect(yield* fileSystem.readLink(projectDestination)).toBe(
            path.relative(path.dirname(projectDestination), foreignTarget),
          );
          expect(yield* fileSystem.exists(userDestination)).toBe(false);

          expect(yield* fileSystem.exists(historyPath)).toBe(true);
          yield* fileSystem.remove(projectDestination);
          const converged = expectSuccess(
            yield* hostTack(fixture, [
              "state",
              "clean",
              "--pending",
              "--project",
              "workspace",
              "--apply",
            ]),
          );
          expect(converged.applied).toMatchObject({ actions: [{ _tag: "applied" }] });
          expect(yield* fileSystem.exists(historyPath)).toBe(false);
          expect(yield* fileSystem.exists(statePath)).toBe(false);
          expect(yield* fileSystem.exists(userDestination)).toBe(false);
          expect(yield* fileSystem.exists(path.dirname(projectDestination))).toBe(true);
        }),
      ),
    { timeout: 20_000 },
  );
});
