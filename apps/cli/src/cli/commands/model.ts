import {
  type AnyCommandSpec,
  commandPathOf as pathOfTag,
  type InputOf,
  invocationErrorCodes,
  type SyncFlags,
} from "@tackup/definitions";
import { Record, Schema } from "effect";
import { NextCommandsSchema } from "../../domain/hints/next-commands.ts";
import type { KnownSpec } from "./command-specs.ts";
import type { flagRequestSpecs } from "./flag-requests.ts";

/** The spec of each request a root flag selects. */
type FlagRequestSpecs = (typeof flagRequestSpecs)[number];
import { commandDeclarations, type CommandDeclaration } from "./declarations.ts";
import type { Selector } from "../../domain/projects/project-schema.ts";
import type { AgentAdapterId, AgentCapability } from "../../domain/agents/agent-adapter-schema.ts";

/** Reports transport that cannot name one valid Tack command invocation. */
export class InvocationError extends Schema.TaggedError<InvocationError>()("InvocationError", {
  code: Schema.Literals(invocationErrorCodes),
  /** The public name of the recognized executable operation, or {@link unknownCommandName}. */
  command: Schema.String.check(Schema.isMinLength(1)),
  message: Schema.String,
  /** The commands the message names as the fix, as data the envelope's `next` is filled from. */
  next: Schema.optionalKey(NextCommandsSchema),
}) {}

/** Planning inputs for selected links and attached project docs mounts. */
export type ReconcilePlanningRequest = SyncFlags & {
  readonly adapterOverride?: ReadonlyArray<AgentAdapterId>;
  readonly cwd?: string;
  readonly includeOptional: boolean;
  readonly requiredCapability?: AgentCapability;
  readonly selector: Selector;
  /** A source, by its label, registration ID or folder, that limits the plan to that source's links and docs mounts. */
  readonly source?: string;
};

/** The request of each command built with the command builder: its tag and its decoded input. */
type BuiltInvocation = KnownSpec extends infer Spec
  ? Spec extends AnyCommandSpec
    ? { readonly _tag: Spec["tag"] } & InputOf<Spec>
    : never
  : never;

/** The request of each flag request, `--help` and `--version`: its tag and its request fields. */
type FlagRequestInvocation = FlagRequestSpecs extends infer Spec
  ? Spec extends FlagRequestSpecs
    ? { readonly _tag: Spec["tag"] } & InputOf<Spec>
    : never
  : never;

/** The parsed, transport-free request handled by the CLI application boundary. */
export type Invocation = FlagRequestInvocation | BuiltInvocation;

/** The tags of the commands built with the command builder. */
export type BuiltTag = BuiltInvocation["_tag"];

/** Format requests accepted by the shared root flag. */

/** One parsed command invocation beside the root transport settings shared by every command. */
export type ParsedInvocation = {
  readonly invocation: Invocation;
  readonly stateDirectory?: string;
  /** The words of an operand that takes only those after `--`, which the parser checks. */
  readonly afterTerminator?: {
    readonly words: ReadonlyArray<string>;
    readonly command: string;
    readonly advice: string;
  };
};

/**
 * The invocation kinds that `--help` and `--version` select. They have no command word, so the
 * command tree does not declare them and `schema` publishes no contract for them.
 */
export type FlagRequestTag = FlagRequestSpecs["tag"];

/** The envelope command name used when no executable operation can be identified. */
export const unknownCommandName = "unknown";

/**
 * The words after `tack` that select one invocation: its declared path, or else the words of its
 * tag, where a final `list` names the group's bare command (`pick-list` is `tack pick`). The flag
 * requests are selected by no word.
 */
export const commandPathOf = (tag: Invocation["_tag"]): ReadonlyArray<string> => {
  if (tag === "help" || tag === "version") return [];
  const declaration: CommandDeclaration = commandDeclarations[tag];
  return pathOfTag(tag, declaration.path);
};

/**
 * Names the public operation that produces one invocation: its space-joined command path, or the
 * tag itself for a {@link FlagRequestTag}.
 */
export const commandNameOf = (tag: Invocation["_tag"]): string =>
  tag === "help" || tag === "version" ? tag : commandPathOf(tag).join(" ");

const invocationTags: ReadonlyArray<Invocation["_tag"]> = [
  ...Record.keys(commandDeclarations),
  "help",
  "version",
];

/** The invocation each command name names. */
const tagsByCommandName: ReadonlyMap<string, Invocation["_tag"]> = new Map(
  invocationTags.toReversed().map((tag) => [commandNameOf(tag), tag]),
);

/** The invocation a public command name names, or `undefined` for a group or an unknown name. */
export const commandTagOf = (name: string): Invocation["_tag"] | undefined =>
  tagsByCommandName.get(name);

/** Reports whether a value is the public name of an executable operation. */
export const isCommandName = (value: unknown): value is string =>
  typeof value === "string" && tagsByCommandName.has(value);

/**
 * Names the executable operation selected by the words after `tack`, or {@link unknownCommandName}
 * when they select only a command group or nothing at all.
 */
export const commandNameOfPath = (path: ReadonlyArray<string>): string => {
  const name = path.join(" ");
  return isCommandName(name) ? name : unknownCommandName;
};
