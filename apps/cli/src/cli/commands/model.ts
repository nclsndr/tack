import {
  type AnyCommandSpec,
  commandPathOf as pathOfTag,
  type InputOf,
  invocationErrorCodes,
} from "@tackup/definitions";
import { Record, Schema } from "effect";
import { NextCommandsSchema } from "../../domain/hints/next-commands.ts";
import type { CoreSpec } from "./core-specs.ts";
import { commandDeclarations, type CommandDeclaration } from "./declarations.ts";
import type { DocsResourceRequest } from "../../domain/docs/docs-schema.ts";
import type { Namespace } from "../../domain/choices/choice-schema.ts";
import type { Selector } from "../../domain/projects/project-schema.ts";
import type { AgentAdapterId, AgentCapability } from "../../domain/agents/agent-adapter-schema.ts";
import type { ResourceKind, SelectableKind } from "../../domain/resources/kinds.ts";
import type { OperatorRunRequest } from "../../domain/execution/execution-schema.ts";

export { InvocationIssue } from "@tackup/definitions";
export { invocationErrorCodes };

/** Reports transport that cannot name one valid Tack command invocation. */
export class InvocationError extends Schema.TaggedError<InvocationError>()("InvocationError", {
  code: Schema.Literals(invocationErrorCodes),
  /** The public name of the recognized executable operation, or {@link unknownCommandName}. */
  command: Schema.String.check(Schema.isMinLength(1)),
  message: Schema.String,
  /** The commands the message names as the fix, as data the envelope's `next` is filled from. */
  next: Schema.optionalKey(NextCommandsSchema),
}) {}

/** An explicit `--project` wins; otherwise the cwd selects its containing registered project. */
type DocsSelection = {
  readonly projectName?: string;
  readonly cwd?: string;
};

type DocsResourceChange = DocsSelection & {
  readonly resource: DocsResourceRequest;
};

type SelectedRemoval = {
  readonly apply: boolean;
  /** Lists every cleanup action in the text view. */
  readonly details: boolean;
  readonly cwd?: string;
  readonly selector: Selector;
};

/** Planning inputs for selected links and attached project docs mounts. */
export type ReconcilePlanningRequest = {
  readonly adapterOverride?: ReadonlyArray<AgentAdapterId>;
  readonly cwd?: string;
  readonly includeOptional: boolean;
  readonly noDocs: boolean;
  readonly requiredCapability?: AgentCapability;
  readonly selector: Selector;
  /** A source label or registration ID that limits the plan to that source's links and docs mounts. */
  readonly source?: string;
};

/** The request of each command built with the command builder: its tag and its decoded input. */
type BuiltInvocation = CoreSpec extends infer Spec
  ? Spec extends AnyCommandSpec
    ? { readonly _tag: Spec["tag"] } & InputOf<Spec>
    : never
  : never;

/** The requests of the commands not built with the command builder yet. */
type DeclaredInvocation =
  | { readonly _tag: "help"; readonly commandPath: ReadonlyArray<string> }
  | { readonly _tag: "version" }
  | { readonly _tag: "doctor" }
  | {
      readonly _tag: "script-run";
      readonly reference: string;
      readonly request: Omit<OperatorRunRequest, "address">;
    }
  | { readonly _tag: "script-show"; readonly reference: string }
  | { readonly _tag: "types"; readonly path?: string; readonly apply: boolean }
  | { readonly _tag: "script-history-list"; readonly limit: number; readonly offset: number }
  | { readonly _tag: "script-history-show"; readonly runId: string }
  | { readonly _tag: "script-history-clear"; readonly apply: boolean }
  | ({ readonly _tag: "docs-attach" } & DocsResourceChange)
  | ({ readonly _tag: "docs-detach" } & DocsResourceChange)
  | ({ readonly _tag: "docs-list" } & DocsSelection)
  | ({
      readonly _tag: "docs-configure";
      readonly destination?: string;
      readonly defaultWritingResource?: DocsResourceRequest;
      readonly clearDefault: boolean;
    } & DocsSelection)
  | ({ readonly _tag: "docs-target"; readonly resource?: DocsResourceRequest } & DocsSelection)
  | {
      readonly _tag: "docs-search";
      readonly query: string;
      readonly limit: number;
      readonly type?: string;
      readonly status?: string;
      readonly tag?: string;
      readonly projectName?: string;
      readonly cwd?: string;
    }
  | {
      readonly _tag: "check";
      readonly paths: ReadonlyArray<string>;
    }
  | {
      readonly _tag: "guide";
      /** The guide to print, as typed; absent, the guides are listed. */
      readonly topic?: string;
    }
  | {
      readonly _tag: "docs-icons";
      readonly word?: string;
    }
  | {
      readonly _tag: "docs-serve";
      readonly projectName?: string;
      readonly cwd?: string;
      /** An explicit browser choice; absent, the host opens one only at an interactive terminal. */
      readonly open?: boolean;
      readonly port?: number;
    }
  | { readonly _tag: "state-init" }
  | {
      readonly _tag: "init";
      /** The adapters `--adapter` named, replacing detection; absent when none was given. */
      readonly adapters?: ReadonlyArray<AgentAdapterId>;
    }
  | {
      readonly _tag: "import-add";
      readonly location: string;
      readonly into?: string;
      readonly skills: ReadonlyArray<string>;
      readonly all: boolean;
      readonly fullDepth: boolean;
      readonly apply: boolean;
    }
  | { readonly _tag: "import-list" }
  | {
      readonly _tag: "import-remove";
      readonly reference: string;
      readonly force: boolean;
      readonly apply: boolean;
    }
  | {
      readonly _tag: "source-add";
      readonly sourcePath: string;
      readonly apply?: boolean;
      /** The JSON declaration's file, or `-` for standard input, which a new tack.yaml takes. */
      readonly config?: string;
    }
  | {
      readonly _tag: "profile-apply";
      readonly reference: string;
      readonly namespace: Namespace;
      readonly targetRoots: ReadonlyArray<string>;
      readonly targetHome?: string | undefined;
      readonly force: boolean;
      readonly apply: boolean;
    }
  | {
      readonly _tag: "profile-save";
      readonly sourcePath: string;
      readonly name: string;
      readonly input: "user+project" | "user" | "project";
      readonly projectName?: string;
      readonly edit: boolean;
      readonly apply: boolean;
    }
  | {
      readonly _tag: "profile-adopt";
      readonly reference: string;
      readonly namespace: Namespace;
      readonly apply: boolean;
    }
  | {
      readonly _tag: "profile-export";
      readonly reference: string;
      readonly output: string;
      readonly apply: boolean;
    }
  | { readonly _tag: "profile-inspect-bundle"; readonly file: string }
  | { readonly _tag: "profile-list" }
  | {
      readonly _tag: "profile-apply-bundle";
      readonly file: string;
      readonly namespace: Namespace;
      readonly targetRoots: ReadonlyArray<string>;
      readonly targetHome?: string;
      readonly force: boolean;
      readonly apply: boolean;
    }
  | {
      readonly _tag: "source-relocate";
      readonly registrationId: string;
      readonly sourcePath: string;
    }
  | { readonly _tag: "source-list" }
  | {
      readonly _tag: "source-remove";
      readonly source: string;
      readonly apply: boolean;
      readonly details: boolean;
    }
  | { readonly _tag: "project-add"; readonly name: string; readonly repositoryCwd?: string }
  | { readonly _tag: "project-list" }
  | {
      readonly _tag: "project-remove";
      readonly name: string;
      readonly apply: boolean;
      readonly details: boolean;
    }
  | {
      readonly _tag: "project-refresh";
      readonly apply: boolean;
      readonly details: boolean;
      readonly cwd?: string;
      readonly selector: Extract<Selector, { readonly _tag: "bare" | "project" | "all" }>;
    }
  | {
      readonly _tag: "catalog";
      readonly details: boolean;
      /** Restricts the report to one resource kind. */
      readonly kind?: ResourceKind;
    }
  | {
      readonly _tag: "explore";
      /**
       * The selection the explorer opens on. Absent, it opens the project that contains the
       * working directory, or else the destination chooser.
       */
      readonly destination?: Namespace;
    }
  | {
      readonly _tag: "pick-include";
      readonly reference: string;
      readonly kind?: SelectableKind;
      readonly namespace: Namespace;
    }
  | {
      readonly _tag: "pick-exclude";
      readonly reference: string;
      readonly kind?: SelectableKind;
      readonly namespace: Namespace;
    }
  | {
      readonly _tag: "pick-remove";
      readonly reference: string;
      readonly kind?: SelectableKind;
      readonly namespace: Namespace;
    }
  | { readonly _tag: "pick-list"; readonly namespace?: Namespace }
  | {
      readonly _tag: "status";
      readonly cwd?: string;
      readonly includeOptional: boolean;
      readonly details: boolean;
      readonly selector: Selector;
    }
  | ({ readonly _tag: "state-clean" } & SelectedRemoval)
  | ({ readonly _tag: "state-clean-pending" } & SelectedRemoval)
  | { readonly _tag: "state-reset"; readonly apply: boolean; readonly details: boolean }
  | { readonly _tag: "upgrade-status" }
  | { readonly _tag: "upgrade" }
  | ({ readonly _tag: "sync"; readonly apply: boolean } & ReconcilePlanningRequest);

/** The parsed, transport-free request handled by the CLI application boundary. */
export type Invocation = DeclaredInvocation | BuiltInvocation;

/** The tags of the commands built with the command builder. */
export type BuiltTag = BuiltInvocation["_tag"];

/** The tags of the invocations not built with the command builder yet. */
export type DeclaredTag = DeclaredInvocation["_tag"];

/** Format requests accepted by the shared root flag. */

/** One parsed command invocation beside the root transport settings shared by every command. */
export type ParsedInvocation = {
  readonly invocation: Invocation;
  readonly stateDirectory?: string;
};

/**
 * The invocation kinds that `--help` and `--version` select. They have no command word, so the
 * command tree does not declare them and `schema` publishes no contract for them.
 */
export type FlagRequestTag = "help" | "version";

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

/** The invocation each command name names; the first tag declared wins, so `state-clean` over `state-clean-pending`. */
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
