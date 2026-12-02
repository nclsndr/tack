import { type Effect, Predicate, Schema } from "effect";
import { type Command, Flag } from "effect/cli";
import type { ExtensionId } from "./extensions.ts";

/** Who owns a CLI command: the core, or one known extension. */
export type Owner = "core" | ExtensionId;

/**
 * Mutation modes published by help and command discovery: `preview-apply` changes nothing without
 * `--apply`; `immediate` persists at once.
 */
export const MutationModeSchema = Schema.Literals([
  "read-only",
  "immediate",
  "preview-apply",
  "execute",
  "conditional",
]);

/** How an operation changes state. */
export type MutationMode = typeof MutationModeSchema.Type;

/**
 * The mode each write reach gives a command. A command that adds or removes a delivery scope (an
 * adapter, a project) carries that scope's links both ways, so both halves of the pair preview.
 */
const modeOfReach = {
  /** It reads and writes nothing. */
  nothing: "read-only",
  /** It changes only intent in the state document, inside a scope that stays; sync delivers it. */
  intent: "immediate",
  /** Links, docs mounts, a source's files, a bundle, deleted records, or a delivery scope. */
  files: "preview-apply",
  /** It takes one record it hands over, such as a review, so the next run takes the next. */
  receipt: "immediate",
  /** It links or unlinks only Tack's own built-in skills at user level, as `init` does. */
  "builtin-links": "immediate",
  /** It runs a declared script. */
  script: "execute",
  /** An interactive session that saves only after the person's review. */
  interactive: "conditional",
} as const satisfies Record<string, MutationMode>;

/** What one run of a command writes, which decides its mode. */
export type WriteReach = keyof typeof modeOfReach;

/** The mode a command's write reach gives it. */
export const modeOf = (writes: WriteReach): MutationMode => modeOfReach[writes];

export const invocationErrorCodes = [
  "extension-disabled",
  "invalid-command",
  "invalid-flag",
  "invalid-selector",
  "missing-argument",
  "terminal-required",
] as const;

/** Reports a transport rule broken while a recognized command builds its invocation. */
export class InvocationIssue extends Schema.TaggedError<InvocationIssue>()("InvocationIssue", {
  code: Schema.Literals(invocationErrorCodes),
  message: Schema.String,
}) {}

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

/** The task groups of `tack --help` and their titles, in reading order. */
export const helpGroupTitles = {
  "set-up": "Set up",
  inspect: "Inspect",
  "select-and-deliver": "Select and deliver",
  docs: "Docs",
  scripts: "Scripts",
  maintain: "Maintain",
} as const;

/** One task group of `tack --help`. */
export type HelpGroup = keyof typeof helpGroupTitles;

/**
 * One row of the operation map in `tack --help`. Commands that share a row hold the same row
 * object, so its usage and summary are written once.
 */
export type HelpRow = {
  readonly group: HelpGroup;
  readonly usage: string;
  readonly summary: string;
};

/** One titled block of `term  meaning` rows that a command's help prints after its flags. */
export type HelpNote = {
  readonly title: string;
  readonly rows: ReadonlyArray<{ readonly term: string; readonly text: string }>;
};

/** What `tack --help` and `tack <command> --help` say about one command. */
export type CommandHelp = {
  readonly row: HelpRow;
  /** The command's own help paragraph; for a group's bare command, the group's. */
  readonly description: string;
  readonly examples: ReadonlyArray<{ readonly command: string; readonly description?: string }>;
  /** Blocks its help prints after the flags, such as what each status value means. */
  readonly notes?: ReadonlyArray<HelpNote>;
};

/** The payload schema of one envelope slot: it decodes and encodes without any service. */
type PayloadSchema = Schema.Codec<unknown>;

/** The schema of each envelope slot a command fills; a slot it never fills is absent. */
export type PayloadSchemas = {
  readonly result?: PayloadSchema;
  readonly plan?: PayloadSchema;
  readonly applied?: PayloadSchema;
};

/** Where the values completion offers for an operand come from. `free` text has none to offer. */
export type ValueSource =
  | "free"
  | "projects"
  | "sources"
  | "registrations"
  /** References to the resources a pick can name. */
  | "selectable"
  /** References to the resources of the kinds the command's owner handles. */
  | "owned"
  | "adapters"
  | "extensions"
  | "guides"
  | "directories"
  | "paths";

/** The grammar of one leaf command: its positional arguments and flags. */
export type Grammar = Command.Command.Config;

/** The values a grammar parses. */
export type Parsed<G extends Grammar> = Command.Command.Config.Infer<G>;

/** The flags a group's parent shares with its commands: flags only, no positional argument. */
export type SharedGrammar = Command.Command.FlagConfig;

/**
 * A command group whose parent parses flags that each of its commands shares, such as `--project`
 * and `--cwd` of `tack docs`. They are accepted before or after the subcommand's name, and each
 * command of the group receives them with its own.
 */
export type GroupSpec<Shared extends SharedGrammar = SharedGrammar> = {
  /** The group's word after `tack`, such as `docs`. */
  readonly name: string;
  readonly owner: Owner;
  readonly shared: Shared;
  /**
   * The group's help paragraph, when it has no bare command to carry it: its bare word then runs
   * nothing and asks for its help, as `tack script` does.
   */
  readonly description?: string;
  /**
   * The help paragraphs of the words below the group that run nothing themselves, such as `review`
   * of `tack docs review wait`.
   */
  readonly words?: Readonly<Record<string, string>>;
};

/** Declares a command group and the flags its commands share. */
export const defineGroup = <const Shared extends SharedGrammar>(group: GroupSpec<Shared>) => group;

/**
 * The parts of a spec its write reach requires: a `files` command takes `--apply` and fills a plan
 * and an applied slot; a read-only command fills only a result; a command that writes at once fills
 * an applied slot and takes no `--apply`.
 */
type ReachShape<
  W extends WriteReach,
  G extends Grammar,
  P extends PayloadSchemas,
> = W extends "files"
  ? G extends { readonly apply: unknown }
    ? P extends { readonly plan: PayloadSchema; readonly applied: PayloadSchema }
      ? unknown
      : never
    : never
  : W extends "nothing"
    ? G extends { readonly apply: unknown }
      ? never
      : P extends {
            readonly result: PayloadSchema;
            readonly plan?: never;
            readonly applied?: never;
          }
        ? unknown
        : never
    : W extends "intent" | "receipt" | "builtin-links"
      ? G extends { readonly apply: unknown }
        ? never
        : P extends { readonly applied: PayloadSchema }
          ? unknown
          : never
      : unknown;

/** The spec half of a CLI command: what parsing, help, completion and discovery need. */
export type CommandSpec<
  Tag extends string = string,
  G extends Grammar = Grammar,
  P extends PayloadSchemas = PayloadSchemas,
  Input = Parsed<G>,
  Shared extends SharedGrammar = {},
> = {
  /** Spells the command path: `adapter-enable` is `tack adapter enable`, `adapter-list` is `tack adapter`. */
  readonly tag: Tag;
  readonly owner: Owner;
  /** Only where the tag's words cannot spell the path, as `profile apply-bundle`. */
  readonly path?: readonly [string, ...Array<string>];
  readonly grammar: G;
  /** The group whose shared flags the command also receives; its path starts with the group's name. */
  readonly group?: GroupSpec<Shared>;
  /**
   * Validates the parsed grammar, with the group's shared flags, into the request; absent, the
   * request is what was parsed.
   */
  readonly decode?: (parsed: Parsed<G> & Parsed<Shared>) => Effect.Effect<Input, InvocationIssue>;
  /** Where the values of each operand come from, by the name its help prints. */
  readonly operands?: Readonly<Record<string, ValueSource>>;
  /**
   * The operand that takes only the words after `--`, by its grammar key, and the advice a word
   * given before it gets. The parser alone would collect every extra word there.
   */
  readonly afterTerminator?: { readonly operand: keyof G & string; readonly advice: string };
  readonly writes: WriteReach;
  /**
   * When the run addresses the user target, which is in the operator's home: `always`, or only for a
   * request whose selector or namespace is the user's. Absent, it never does.
   */
  readonly userTarget?: "always" | "selected";
  /** The tag of the command that undoes this one, which must have the same mode. */
  readonly inverse?: string;
  /** Set when every payload of the command is part of the stable `--json` contract. */
  readonly stable?: true;
  /**
   * Set to `false` when a bare list command does not also answer to `list` and `ls`, as
   * `tack import` does not; absent, it does.
   */
  readonly listSpellings?: false;
  readonly payloads: P;
  readonly help: CommandHelp;
};

/** Any spec, whatever its tag, grammar, payloads and request. */
export type AnyCommandSpec = Omit<CommandSpec, "decode" | "group"> & {
  readonly group?: GroupSpec;
  readonly decode?: (parsed: never) => Effect.Effect<unknown, InvocationIssue>;
};

/**
 * The spec of a request that a root flag selects, as `--help` and `--version` are. No command word
 * selects it, so it has no path, grammar, mode or help row: the host builds its request, whose
 * schema the spec declares.
 */
export type FlagRequestSpec<
  Tag extends string = string,
  P extends PayloadSchemas = PayloadSchemas,
  R extends Schema.Top = Schema.Top,
> = {
  readonly tag: Tag;
  readonly owner: "core";
  /** The root flag that selects it. */
  readonly flag: `--${string}`;
  /** The fields of the request beside its tag. */
  readonly request: R;
  readonly payloads: P;
};

/** Declares a request a root flag selects. Pure, as {@link defineCommand} is. */
export const defineFlagRequest = <
  const Tag extends string,
  const P extends PayloadSchemas,
  const R extends Schema.Top,
>(
  spec: FlagRequestSpec<Tag, P, R>,
) => spec;

/** Any spec: a command's, or a flag request's. */
export type AnySpec = AnyCommandSpec | FlagRequestSpec;

/**
 * The request one spec receives: for a command, what its `decode` returns, or else its parsed
 * grammar, which `CommandSpec` makes the type of an absent `decode`; for a flag request, the type
 * of its request schema.
 */
export type InputOf<S extends AnySpec> = S extends AnyCommandSpec
  ? NonNullable<S["decode"]> extends (
      parsed: never,
      context: never,
    ) => Effect.Effect<infer Input, InvocationIssue>
    ? Input
    : never
  : S extends FlagRequestSpec<string, PayloadSchemas, infer R>
    ? R["Type"]
    : never;

/** The tag of the target a decoded request names under one key, when it names one there. */
const targetTag = (request: object, key: "selector" | "namespace") => {
  const target = Predicate.hasProperty(request, key) ? request[key] : undefined;
  return Predicate.hasProperty(target, "_tag") ? target._tag : undefined;
};

/** Whether one request of a command addresses the user target, as its spec and its target say. */
export const addressesUser = (
  { userTarget }: Pick<CommandSpec, "userTarget">,
  request: object,
): boolean => {
  const selector = targetTag(request, "selector");
  return (
    userTarget === "always" ||
    (userTarget === "selected" &&
      (selector === "user" || selector === "all" || targetTag(request, "namespace") === "user"))
  );
};

/**
 * Declares the spec half of a command. Pure, so an extension declares its commands without the
 * core. The write reach must agree with the grammar and payloads, or the call does not compile.
 */
export const defineCommand = <
  const Tag extends string,
  const G extends Grammar,
  const P extends PayloadSchemas,
  const W extends WriteReach,
  const Shared extends SharedGrammar = {},
  Input = Parsed<G> & Parsed<Shared>,
>(
  spec: CommandSpec<Tag, G, P, Input, Shared> & { readonly writes: W } & ReachShape<W, G, P>,
) => spec;

/**
 * The words after `tack` that select a command: its declared path, or else the words of its tag,
 * where a final `list` names the group's bare command (`pick-list` is `tack pick`).
 */
export const commandPathOf = (
  tag: string,
  path?: readonly [string, ...Array<string>],
): ReadonlyArray<string> => {
  if (path !== undefined) return path;
  const words = tag.split("-");
  return words.at(-1) === "list" ? words.slice(0, -1) : words;
};
