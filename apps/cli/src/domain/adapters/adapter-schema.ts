import { Schema } from "effect";

import { adapterIds } from "./adapter.ts";
import { sortedUnique } from "../identity/ordering.ts";

/** The built-in adapters supported by Tack, the keys of the adapter table. */
export const AdapterIdSchema = Schema.Literals(adapterIds);

const AdapterDirectorySegmentSchema = Schema.String.check(Schema.isMinLength(1)).check(
  Schema.makeFilter((segment) =>
    segment === "." || segment === ".." || segment.includes("/") || segment.includes("\\")
      ? ["Adapter directory segments must be relative path names."]
      : [],
  ),
);

const AdapterDirectorySchema = Schema.NonEmptyArray(AdapterDirectorySegmentSchema);

/**
 * What a harness does, by its own documentation, when its user folder and a project's folder hold
 * two different resources of one kind and name: `user` uses the user's, `project` the project's,
 * and `both` lists both.
 */
const SameNameRuleSchema = Schema.Literals(["user", "project", "both"]);

/** A documented same-name rule per kind; a kind left out has no documented rule. */
const SameNameRulesSchema = Schema.Struct({
  skill: Schema.optionalKey(SameNameRuleSchema),
  agent: Schema.optionalKey(SameNameRuleSchema),
});

/** A harness's documented same-name rule. */
export type SameNameRule = typeof SameNameRuleSchema.Type;

/**
 * One adapter's destinations: a row of the adapter table. What the adapter delivers derives from
 * them; one without directories for agents links no agent.
 */
const AdapterDestinationsSchema = Schema.Struct({
  projectSkillDirectory: AdapterDirectorySchema,
  userSkillDirectory: AdapterDirectorySchema,
  projectAgentDirectory: Schema.optionalKey(AdapterDirectorySchema),
  userAgentDirectory: Schema.optionalKey(AdapterDirectorySchema),
  /**
   * The harness keeps a skill whose frontmatter sets `disable-model-invocation: true` out of the
   * list it gives the model, so the skill's description takes no room in the agent's context.
   */
  hidesModelDisabledSkills: Schema.optionalKey(Schema.Literal(true)),
  /** Which of two same-name resources the harness uses; absent when its docs state no rule. */
  sameName: Schema.optionalKey(SameNameRulesSchema),
  /**
   * The settings file where Tack writes the settings entries of the hooks it delivers, in a project
   * root and for the user. One without them delivers no hook.
   */
  projectHookSettings: Schema.optionalKey(AdapterDirectorySchema),
  userHookSettings: Schema.optionalKey(AdapterDirectorySchema),
  /**
   * The settings file for hooks in a project root that the project's team may commit, its shared
   * hook file. Tack writes a project's hooks there only once the operator turns it on for that
   * project, and then in place of `projectHookSettings`.
   */
  sharedProjectHookSettings: Schema.optionalKey(AdapterDirectorySchema),
  /**
   * The hook events the harness runs, when it runs fewer than the format Tack copies hooks in, which
   * is Claude Code's. A hook that names another event is not written for this harness.
   */
  hookEvents: Schema.optionalKey(Schema.Array(Schema.String.check(Schema.isMinLength(1)))),
  /**
   * The handler types the harness runs, each with the handler keys it runs, when it runs less than
   * Claude Code's format. A hook with a handler of another type, or a key outside its list, is not
   * written for this harness.
   */
  hookHandlers: Schema.optionalKey(
    Schema.Record(
      Schema.String.check(Schema.isMinLength(1)),
      Schema.Array(Schema.String.check(Schema.isMinLength(1))),
    ),
  ),
  /** How the harness handles a hook Tack writes differently from its author's intent, as a clause. */
  hookLimit: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1))),
});

/** The strict, code-owned description of one adapter's destinations. */
export const AdapterDescriptorSchema = Schema.Struct({
  ...AdapterDestinationsSchema.fields,
  id: AdapterIdSchema,
});

/** The persisted canonical enabled-adapter collection. */
export const EnabledAdaptersSchema = Schema.Array(AdapterIdSchema).check(
  sortedUnique((adapter) => adapter, {
    duplicate: "Enabled adapters must be unique.",
    unordered: "Enabled adapters must use canonical code-unit ordering.",
  }),
);

/** A validated adapter ID. */
export type AdapterId = typeof AdapterIdSchema.Type;

/** One row of the adapter table, which the table key completes into a descriptor. */
export type AdapterDestinations = typeof AdapterDestinationsSchema.Type;

/** A validated adapter descriptor. */
export type AdapterDescriptor = typeof AdapterDescriptorSchema.Type;
