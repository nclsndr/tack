import { Schema } from "effect";

import { agentAdapterIds } from "./agent-adapter.ts";
import { sortedUnique } from "../identity/ordering.ts";

/** The built-in agent adapters supported by Tack, the keys of the adapter table. */
export const AgentAdapterIdSchema = Schema.Literals(agentAdapterIds);

const AdapterDirectorySegmentSchema = Schema.String.check(Schema.isMinLength(1)).check(
  Schema.makeFilter((segment) =>
    segment === "." || segment === ".." || segment.includes("/") || segment.includes("\\")
      ? ["Adapter directory segments must be relative path names."]
      : [],
  ),
);

const AdapterDirectorySchema = Schema.NonEmptyArray(AdapterDirectorySegmentSchema);

/**
 * One adapter's destinations: a row of the adapter table. What the adapter delivers derives from
 * them; one without command directories links no command, one without agent directories no agent.
 */
const AgentAdapterDestinationsSchema = Schema.Struct({
  projectSkillDirectory: AdapterDirectorySchema,
  userSkillDirectory: AdapterDirectorySchema,
  projectCommandDirectory: Schema.optionalKey(AdapterDirectorySchema),
  userCommandDirectory: Schema.optionalKey(AdapterDirectorySchema),
  /** How the agent handles a linked command differently from its author's intent, as a clause. */
  commandLimit: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1))),
  projectAgentDirectory: Schema.optionalKey(AdapterDirectorySchema),
  userAgentDirectory: Schema.optionalKey(AdapterDirectorySchema),
});

/** The strict, code-owned description of one adapter's destinations. */
export const AgentAdapterDescriptorSchema = Schema.Struct({
  ...AgentAdapterDestinationsSchema.fields,
  id: AgentAdapterIdSchema,
});

/** The persisted canonical enabled-adapter collection. */
export const EnabledAdaptersSchema = Schema.Array(AgentAdapterIdSchema).check(
  sortedUnique((adapter) => adapter, {
    duplicate: "Enabled adapters must be unique.",
    unordered: "Enabled adapters must use canonical code-unit ordering.",
  }),
);

/** A validated agent adapter ID. */
export type AgentAdapterId = typeof AgentAdapterIdSchema.Type;

/** One row of the adapter table, which the table key completes into a descriptor. */
export type AgentAdapterDestinations = typeof AgentAdapterDestinationsSchema.Type;

/** A validated adapter descriptor. */
export type AgentAdapterDescriptor = typeof AgentAdapterDescriptorSchema.Type;
