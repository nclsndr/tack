import { Flag } from "effect/cli";
import { ProjectNameSchema, type Selector } from "../../domain/projects/project-schema.ts";
import { booleanFlag, optionalFlag, optionalStringFlag } from "./flag-utils.ts";

/** Current-directory override used by target-aware command families. */
export const cwdFlag = optionalStringFlag("cwd", "Resolve the target from this directory");

/** Project selector flag. */
export const projectFlag = optionalFlag(
  Flag.String("project").pipe(Flag.withSchema(ProjectNameSchema)),
  "Select a registered project",
);

/** User selector flag. */
export const userFlag = booleanFlag("user", "Select the user namespace");

/** The selector flags a target-aware command parsed. */
export type SelectorOptions = {
  readonly projectName: typeof ProjectNameSchema.Type | undefined;
  readonly user: boolean;
  readonly all?: boolean;
  readonly cwd?: string | undefined;
};

/** Selects one named project, or the bare current-directory scope when no project is named. */
const projectSelectorOf = (
  projectName: string | undefined,
): Extract<Selector, { readonly _tag: "bare" | "project" }> =>
  projectName === undefined ? { _tag: "bare" } : { _tag: "project", projectName };

/**
 * Picks the target named by selector flags without rejecting conflicts; `--user` takes precedence
 * over `--project`. Use {@link selectorFrom} unless the command records conflicts itself.
 */
export const selectorOf = (options: SelectorOptions): Selector =>
  options.user === true
    ? { _tag: "user" }
    : options.all === true
      ? { _tag: "all" }
      : projectSelectorOf(options.projectName);
