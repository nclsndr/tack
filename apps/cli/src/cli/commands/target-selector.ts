import { Effect } from "effect";
import type { Namespace } from "../../domain/choices/choice-schema.ts";
import type { Selector } from "../../domain/projects/project-schema.ts";
import { booleanFlag } from "./flag-utils.ts";
import { InvocationIssue } from "@tackup/definitions";

import { selectorOf, type SelectorOptions } from "./selector-flags.ts";

export { cwdFlag, projectFlag, userFlag } from "./selector-flags.ts";

/** Refuses a selector the flags cannot form. */
const invalid = (code: "invalid-selector", message: string) =>
  Effect.fail(new InvocationIssue({ code, message }));
/** Machine-wide selector flag. */
export const allFlag = booleanFlag("all", "Select every project and the user target");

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
