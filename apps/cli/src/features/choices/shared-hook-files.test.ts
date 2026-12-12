import { expect, it } from "@effect/vitest";
import { Effect, FileSystem } from "effect";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { emptyState, type State } from "../../domain/state/state-schema.ts";
import type { StateCheckpointWriter } from "../../services/state-store.ts";
import { setSharedHookFile } from "./shared-hook-files.ts";

/** A writer over one state in memory, which each checkpoint replaces. */
const memoryWriter = (initial: State) => {
  let current = initial;
  const writer: StateCheckpointWriter = {
    current: () => current,
    checkpoint: (mutate) =>
      Effect.map(mutate(current), ({ state, value }) => {
        current = state;
        return value;
      }),
    deleteState: () => Effect.void,
    stateExists: () => true,
  };
  return { writer, current: () => current };
};

const withProject = (roots: ReadonlyArray<string>): State => ({
  ...emptyState(),
  data: {
    ...emptyState().data,
    projects: [{ name: "app", gitCommonDirectory: `${roots[0]}/.git`, roots, removingRoots: [] }],
  },
});

it.layer(LiveTestLayer)("sharing a project's hooks", (test) => {
  test.effect(
    "refuses a project rooted at the home folder, whose shared file is the user's own",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const home = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "tack-home-" }),
        );
        const { writer, current } = memoryWriter(withProject([home]));
        const refused = yield* Effect.flip(
          setSharedHookFile(
            writer,
            { projectName: "app", adapter: "codex" },
            { enabled: true, home },
          ),
        );
        expect(refused).toMatchObject({
          code: "shared-hook-file-is-user-file",
          message: `${home}/.codex/hooks.json is your own codex hook file, not one a team commits: project app has a root at your home folder, so it cannot share its hooks there.`,
        });
        expect(current()).toEqual(withProject([home]));
        // A project elsewhere shares them.
        const { writer: other } = memoryWriter(withProject([`${home}/code/app`]));
        const shared = yield* setSharedHookFile(
          other,
          { projectName: "app", adapter: "codex" },
          { enabled: true, home },
        );
        expect(shared).toMatchObject({ enabled: true, changed: true });
        // An unknown home folder is a refusal, never a pass; turning the file off needs none.
        const { writer: unknown } = memoryWriter(withProject([home]));
        const unchecked = yield* Effect.flip(
          setSharedHookFile(
            unknown,
            { projectName: "app", adapter: "codex" },
            { enabled: true, home: undefined },
          ),
        );
        expect(unchecked).toMatchObject({ code: "shared-hook-file-home-unknown" });
        expect(
          yield* setSharedHookFile(
            unknown,
            { projectName: "app", adapter: "codex" },
            { enabled: false },
          ),
        ).toMatchObject({ enabled: false, changed: false });
      }).pipe(Effect.scoped),
  );
});
