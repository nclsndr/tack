import { Effect } from "effect";
import type { Namespace } from "../../domain/choices/choice-schema.ts";
import type { ProjectNameSchema, Selector } from "../../domain/projects/project-schema.ts";
import { booleanFlag } from "./flag-utils.ts";
import { invalid } from "./invocation-receiver.ts";
import type { InvocationIssue } from "./model.ts";

type SelectorOptions = {
  readonly projectName: typeof ProjectNameSchema.Type | undefined;
  readonly user: boolean;
  readonly all?: boolean;
  readonly cwd?: string | undefined;
};

export { cwdFlag, projectFlag } from "./selector-flags.ts";
/** User selector flag. */
export const userFlag = booleanFlag("user", "Select the user namespace");
/** Machine-wide selector flag. */
export const allFlag = booleanFlag("all", "Select every project and the user target");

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

/** Translates selector flags into one target selector. */
export const selectorFrom = (options: SelectorOptions): Effect.Effect<Selector, InvocationIssue> =>
  Number(options.user === true) +
    Number(options.all === true) +
    Number(options.projectName !== undefined) >
  1
    ? invalid("invalid-selector", "Choose at most one of --project, --user and --all.")
    : options.cwd !== undefined &&
        (options.user || options.all === true || options.projectName !== undefined)
      ? invalid("invalid-selector", "--cwd can only be used with a bare selector.")
      : Effect.succeed(selectorOf(options));

export function namespaceFrom(
  options: SelectorOptions,
  required: true,
): Effect.Effect<Namespace, InvocationIssue>;
export function namespaceFrom(
  options: SelectorOptions,
  required: false,
): Effect.Effect<Namespace | undefined, InvocationIssue>;
/** Translates selector flags into one optional or required choice namespace. */
export function namespaceFrom(
  options: SelectorOptions,
  required: boolean,
): Effect.Effect<Namespace | undefined, InvocationIssue> {
  return selectorFrom(options).pipe(
    Effect.flatMap((selector) => {
      if (selector._tag === "project" || selector._tag === "user") return Effect.succeed(selector);
      return required === true
        ? invalid("invalid-selector", "Choose exactly one namespace with --project or --user.")
        : Effect.succeed(undefined);
    }),
  );
}
