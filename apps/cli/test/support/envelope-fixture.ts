import { Effect, FileSystem, Path } from "effect";
import { declare, seedSource, skillText } from "./source-tree.ts";
import type { TackIsolation } from "./tack-process.ts";

/** One machine without state: a home, an empty repository folder and a source with one skill. */
export type CliFixture = {
  readonly destinationSentinelPath: string;
  readonly homeDirectory: string;
  readonly repositoryDirectory: string;
  readonly sourceDirectory: string;
  readonly stateDirectory: string;
  readonly worktreeDirectory: string;
};

/** Creates a {@link CliFixture} under a scoped temporary root. */
export const withFixture = <A, E, R>(use: (fixture: CliFixture) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const temporaryRoot = yield* fileSystem.makeTempDirectoryScoped({ prefix: "tack-cli-test-" });
    const root = yield* fileSystem.realPath(temporaryRoot);
    const homeDirectory = path.join(root, "home");
    const repositoryDirectory = path.join(root, "repository");
    const sourceDirectory = path.join(root, "source");
    const stateDirectory = path.join(root, "state");
    const worktreeDirectory = path.join(root, "worktree");
    const destinationSentinelPath = path.join(homeDirectory, "destination-sentinel.txt");
    yield* fileSystem.makeDirectory(homeDirectory, { recursive: true });
    yield* fileSystem.makeDirectory(repositoryDirectory, { recursive: true });
    yield* seedSource(sourceDirectory, {
      "tack.yaml": declare("source", "skills:", "  - path: skills"),
      "skills/valid/SKILL.md": skillText("valid", {
        description: "Valid skill",
        tack: ["user-activation: default"],
        body: "",
      }),
    });
    yield* fileSystem.writeFileString(destinationSentinelPath, "operator-owned\n");

    return yield* use({
      destinationSentinelPath,
      homeDirectory,
      repositoryDirectory,
      sourceDirectory,
      stateDirectory,
      worktreeDirectory,
    });
  });

/** The fixture's own home and state, so no run reaches the operator's. */
export const isolationOf = (fixture: CliFixture): TackIsolation => ({
  home: fixture.homeDirectory,
  state: fixture.stateDirectory,
});
