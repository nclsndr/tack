import { Option, Schema } from "effect";
import { Flag } from "effect/cli";
import { ProjectNameSchema } from "../shared/identity.ts";

/** Creates a repeat-safe boolean CLI flag. */
export const booleanFlag = (name: string, description: string) =>
  Flag.Boolean(name).pipe(
    Flag.atMost(1),
    Flag.map((values) => values.length === 1 && values[0] === true),
    Flag.withDescription(description),
  );

/**
 * The grammar part of a command that previews and writes only with `--apply`. A spec whose write
 * reach is `files` must include it.
 */
export const previewApply = { apply: booleanFlag("apply", "Apply the planned changes") };

/**
 * Accepts a flag at most once, yielding `undefined` when it is absent. The outer `Flag.optional`
 * keeps the flag documented as optional; `Flag.atMost` alone would be reported as required.
 */
export const optionalFlag = <A>(flag: Flag.Flag<A>, description: string) =>
  Flag.optional(flag.pipe(Flag.atMost(1))).pipe(
    Flag.map((values) => Option.getOrUndefined(values)?.[0]),
    Flag.withDescription(description),
  );

/** Accepts a whole-number flag at most once, documented with the `integer` value type. */
export const optionalIntegerFlag = (
  name: string,
  bounds: { readonly minimum: number; readonly maximum: number },
  description: string,
) =>
  optionalFlag(
    Flag.String(name).pipe(
      Flag.withSchema(Schema.NumberFromString.check(Schema.isInt(), Schema.isBetween(bounds))),
      Flag.withMetavar("integer"),
    ),
    description,
  );

/** Accepts a string flag at most once, yielding `undefined` when it is absent. */
export const optionalStringFlag = (name: string, description: string) =>
  optionalFlag(Flag.String(name), description);

/** The scope a command requests: bare, one project, the user, or all. */
export type Selector =
  | { readonly _tag: "bare" }
  | { readonly _tag: "all" }
  | { readonly _tag: "project"; readonly projectName: string }
  | { readonly _tag: "user" };

/** Current-directory override used by target-aware command families. */
export const cwdFlag = optionalStringFlag("cwd", "Resolve the target from this directory");

/** A `--project` flag that takes a registered project's name, with the help one command gives it. */
export const projectNameFlag = (description: string) =>
  optionalFlag(
    Flag.String("project").pipe(Flag.withSchema(ProjectNameSchema), Flag.withMetavar("name")),
    description,
  );

/** Project selector flag. */
export const projectFlag = projectNameFlag(
  "Select a registered project by name; inside it, leave this out",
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
