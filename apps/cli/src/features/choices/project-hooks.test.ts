import { expect, it } from "@effect/vitest";
import { Effect, FileSystem } from "effect";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { emptyState, type State } from "../../domain/state/state-schema.ts";
import type { StateCheckpointWriter } from "../../services/state-store.ts";
import { listProjectHooks, setProjectHooks } from "./project-hooks.ts";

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
    stateDirectory: "/home/ada/.tack",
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

const codexInApp = { projectName: "app", adapter: "codex" } as const;

it.layer(LiveTestLayer)("turning a project's hooks on and off", (test) => {
  test.effect(
    "refuses a project rooted at the home folder, whose shared hook file is the user's own",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const home = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "tack-home-" }),
        );
        const { writer, current } = memoryWriter(withProject([home]));
        const refused = yield* Effect.flip(
          setProjectHooks(writer, codexInApp, { enabled: true, home }),
        );
        expect(refused).toMatchObject({
          code: "project-hooks-user-file",
          message: `${home}/.codex/hooks.json is your own codex hook file, not one a team commits: project app has a root at your home folder, so Tack cannot write its hooks there.`,
        });
        expect(current()).toEqual(withProject([home]));
        // A project elsewhere turns them on.
        const { writer: other } = memoryWriter(withProject([`${home}/code/app`]));
        expect(yield* setProjectHooks(other, codexInApp, { enabled: true, home })).toMatchObject({
          enabled: true,
          changed: true,
        });
      }).pipe(Effect.scoped),
  );

  test.effect.each([
    ["unset", undefined],
    ["empty", ""],
  ] as const)("refuses an %s home folder, and needs none to turn the hooks off", ([, home]) =>
    Effect.gen(function* () {
      const { writer, current } = memoryWriter(withProject(["/work/app"]));
      const refused = yield* Effect.flip(
        setProjectHooks(writer, codexInApp, { enabled: true, home }),
      );
      expect(refused).toMatchObject({ code: "project-hooks-home-unknown" });
      expect(current()).toEqual(withProject(["/work/app"]));
      expect(yield* setProjectHooks(writer, codexInApp, { enabled: false, home })).toMatchObject({
        enabled: false,
        changed: false,
      });
    }),
  );

  test.effect("lists the setting of every project or of one, and refuses an unknown project", () =>
    Effect.gen(function* () {
      const state = withProject(["/work/app", "/work/app-next"]);
      const { writer, current } = memoryWriter(state);
      const setting = {
        ...codexInApp,
        adapterEnabled: false,
        files: ["/work/app/.codex/hooks.json", "/work/app-next/.codex/hooks.json"],
      };
      const home = "/home/ada";
      expect(yield* listProjectHooks(state, undefined, home)).toEqual([
        { ...setting, enabled: false },
      ]);
      yield* setProjectHooks(writer, codexInApp, { enabled: true, home });
      expect(yield* listProjectHooks(current(), "app", home)).toEqual([
        { ...setting, enabled: true },
      ]);
      // A root at the home folder has the user's own file, which the project does not write.
      expect(yield* listProjectHooks(current(), "app", "/work/app-next")).toEqual([
        { ...setting, enabled: true, files: ["/work/app/.codex/hooks.json"] },
      ]);
      // Turning the hooks off names the same files, as no project sync cleans the user's own.
      const { writer: other } = memoryWriter(current());
      expect(
        yield* setProjectHooks(other, codexInApp, { enabled: false, home: "/work/app-next" }),
      ).toMatchObject({ changed: true, files: ["/work/app/.codex/hooks.json"] });
      // With a second project, the name narrows the list to its own setting.
      const site = {
        name: "site",
        gitCommonDirectory: "/work/site/.git",
        roots: ["/work/site"],
        removingRoots: [],
      };
      const both = { ...state, data: { ...state.data, projects: [...state.data.projects, site] } };
      const named = (settings: Effect.Success<ReturnType<typeof listProjectHooks>>) =>
        settings.map(({ projectName }) => projectName);
      expect(named(yield* listProjectHooks(both, undefined, home))).toEqual(["app", "site"]);
      expect(named(yield* listProjectHooks(both, "site", home))).toEqual(["site"]);
      expect(yield* Effect.flip(listProjectHooks(state, "site", home))).toMatchObject({
        code: "choice-project-not-found",
        projectName: "site",
      });
    }),
  );
});
