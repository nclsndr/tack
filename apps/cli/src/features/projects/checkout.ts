import { Effect, FileSystem, Match, Path } from "effect";
import { Git } from "../../services/git.ts";
import { projectAddAnywhere } from "../../domain/hints/next-commands.ts";
import { isInside } from "../../domain/identity/path-containment.ts";
import { projectLifecycle } from "../../domain/projects/project-schema.ts";
import type { State } from "../../domain/state/state-schema.ts";
import { observeDirectory } from "./project-observation.ts";
import { resolveContainingRoot, TargetSelectionError } from "./project.ts";

/**
 * Where a working directory sits for Tack: in a registered project root, in a Git worktree of a
 * registered project that refresh has not added yet, in a Git repository no project registers, or
 * outside any repository Tack could register.
 */
export type CheckoutObservation =
  | { readonly _tag: "registered-root"; readonly projectName: string; readonly root: string }
  | { readonly _tag: "unregistered-worktree"; readonly projectName: string; readonly root: string }
  | {
      readonly _tag: "unregistered-repository";
      readonly root: string;
      /**
       * A free project name: the one the Tack section of its agent instructions gives, else the
       * worktree folder's name.
       */
      readonly suggestedName: string;
    }
  | { readonly _tag: "outside-repository" };

const outside: CheckoutObservation = { _tag: "outside-repository" };

/**
 * A project name from a folder name: characters a name may not hold become `-`, a name starts
 * with a letter or digit, and a name another project holds gets the first free `-N` suffix.
 */
const freeProjectName = (folder: string, taken: ReadonlySet<string>) => {
  const base = folder.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[^A-Za-z0-9]+/, "");
  const name = base.length === 0 ? "project" : base;
  if (taken.has(name) === false) return name;
  let suffix = 2;
  while (taken.has(`${name}-${suffix}`) === true) suffix += 1;
  return `${name}-${suffix}`;
};

/**
 * The Tack section that `use-tack` writes into a project's agent instructions, from its opening
 * comment to its closing one, which names the project as (project `NAME`).
 */
const tackSectionProject =
  /<!-- tack-block v\d+ -->[\s\S]*?\(project `([^`\s]+)`\)[\s\S]*?<!-- \/tack-block -->/;

/** The agent instruction files that can hold the Tack section, in the order they are read. */
const instructionFiles = ["AGENTS.md", "CLAUDE.md"] as const;

/**
 * The project name the Tack section of the agent instructions at `root` gives, which a clone of
 * the project should register under; undefined when no file there holds the section.
 */
const sectionProjectName = Effect.fnUntraced(function* (root: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const names = yield* Effect.forEach(instructionFiles, (file) =>
    fileSystem.readFileString(path.join(root, file)).pipe(
      Effect.map((text) => tackSectionProject.exec(text)?.[1]),
      Effect.orElseSucceed(() => undefined),
    ),
  );
  return names.find((name) => name !== undefined);
});

/**
 * Observes where `cwd` sits. A registered root is read from state alone; otherwise Git names the
 * repository's common directory and the worktree that holds `cwd`. Every failure to observe, such
 * as a missing directory or a folder outside any repository, reads as outside a repository: the
 * observation only chooses a hint, so it never fails the command that asked.
 */
export const observeCheckout = Effect.fnUntraced(
  function* (state: State, cwd: string) {
    const { canonicalCwd, containing } = yield* resolveContainingRoot(state, cwd);
    if (containing !== undefined)
      return { _tag: "registered-root", ...containing } satisfies CheckoutObservation;
    const git = yield* Git;
    const path = yield* Path.Path;
    const commonDirectory = yield* observeDirectory(
      yield* git.resolveCommonDirectory(canonicalCwd),
      canonicalCwd,
    );
    const worktrees = yield* git.listWorktrees(canonicalCwd);
    const roots = yield* Effect.forEach(
      worktrees.filter(({ bare }) => bare === false),
      (worktree) => observeDirectory(worktree.path, canonicalCwd),
    );
    // Worktrees that hold the directory are nested prefixes of it; the deepest one holds it.
    const root = roots
      .flatMap((observation) =>
        observation._tag === "directory" && isInside(observation.path, canonicalCwd)
          ? [observation.path]
          : [],
      )
      .sort((left, right) => right.length - left.length)[0];
    if (root === undefined) return outside;
    const project = state.data.projects.find(
      (candidate) =>
        projectLifecycle(candidate) === "active" &&
        commonDirectory._tag === "directory" &&
        candidate.gitCommonDirectory === commonDirectory.path,
    );
    return project === undefined
      ? ({
          _tag: "unregistered-repository",
          root,
          suggestedName: freeProjectName(
            (yield* sectionProjectName(root)) ?? path.basename(root),
            new Set(state.data.projects.map(({ name }) => name)),
          ),
        } satisfies CheckoutObservation)
      : ({
          _tag: "unregistered-worktree",
          projectName: project.name,
          root,
        } satisfies CheckoutObservation);
  },
  Effect.orElseSucceed((): CheckoutObservation => outside),
);

/**
 * Where a directory that no registered root holds sits, and the command that makes it selectable:
 * refresh adds a new worktree of a registered project, and add registers a repository no project
 * holds. A registered root needs neither, and outside a repository there is nothing to register.
 */
export const bareSelectionHint = (
  observation: CheckoutObservation,
): { readonly cause: string; readonly next: ReadonlyArray<string> } | undefined =>
  Match.valueTags(observation, {
    "unregistered-worktree": ({ projectName }) => ({
      cause: `It is a worktree of project ${projectName} that Tack has not registered yet.`,
      next: ["tack", "project", "refresh", "--apply"],
    }),
    "unregistered-repository": ({ suggestedName }) => ({
      cause: "It is in a Git repository that no project registers.",
      next: ["tack", "project", "add", suggestedName],
    }),
    "registered-root": () => undefined,
    "outside-repository": () => undefined,
  });

/**
 * Completes a bare selection that found no registered root with where its directory sits and the
 * command that makes it selectable. Any other failure, and one whose directory no hint fits, is
 * returned as it was: the hint never replaces the selection failure.
 */
export const withCheckoutHint = (state: State, error: TargetSelectionError) => {
  const { path } = error;
  if (
    error.code !== "bare-target-requires-registered-root" ||
    path === undefined ||
    error.next !== undefined
  )
    return Effect.succeed(error);
  return Effect.gen(function* () {
    const hint = bareSelectionHint(yield* observeCheckout(state, path));
    return hint === undefined
      ? error
      : new TargetSelectionError({
          code: error.code,
          message: `${error.message} ${hint.cause}`,
          path,
          ...(error.projectName === undefined ? {} : { projectName: error.projectName }),
          ...(error.root === undefined ? {} : { root: error.root }),
          next: [hint.next],
        });
  });
};

/**
 * The project to register next, once a source's resources reached every registered project: in a
 * Git repository no project registers, register it, as `project add` does from there; with no
 * project registered, register one by name and path. Undefined otherwise.
 */
export const projectRegistrationNext = Effect.fnUntraced(function* (state: State, cwd: string) {
  const checkout = yield* observeCheckout(state, cwd);
  if (checkout._tag === "unregistered-repository")
    return ["tack", "project", "add", checkout.suggestedName];
  return state.data.projects.some((project) => projectLifecycle(project) === "active")
    ? undefined
    : projectAddAnywhere("NAME");
});
