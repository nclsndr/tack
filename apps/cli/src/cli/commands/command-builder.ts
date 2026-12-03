import {
  type AnyCommandSpec,
  commandPathOf,
  type ExtensionId,
  type GroupSpec,
} from "@tackup/definitions";
import { Effect, Predicate, Schema } from "effect";
import { Command } from "effect/cli";
import { commandSpecs } from "./command-specs.ts";
import { receive } from "./invocation-receiver.ts";
import { helpNotes } from "./help-notes.ts";
import { listAlias } from "./list-alias.ts";
import { InvocationError, type Invocation, type ParsedInvocation } from "./model.ts";
import { rootCommand } from "./root-command.ts";
import { sync, syncFor } from "./sync.ts";

/** The words after `tack` that select a built command. */
const pathOf = (spec: AnyCommandSpec) => commandPathOf(spec.tag, spec.path);

/** Whether `spec`'s path starts with `path` and is longer. */
const isUnder = (path: ReadonlyArray<string>, spec: AnyCommandSpec) =>
  pathOf(spec).length > path.length && path.every((word, index) => pathOf(spec)[index] === word);

/** The word that names a built command inside its group: the last word of its path. */
const wordOf = (spec: AnyCommandSpec) => pathOf(spec).slice(-1).join("");

/** The parent of a group: it parses the flags the group's commands share. */
const makeRoot = (group: GroupSpec) =>
  Command.make(group.name).pipe(Command.withSharedFlags(group.shared));

const roots = new Map<GroupSpec, ReturnType<typeof makeRoot>>();

/**
 * The parent of `group`, made once, so each of its commands reads the shared flags from the parent
 * the tree holds.
 */
const rootOf = (group: GroupSpec) => {
  const made = roots.get(group) ?? makeRoot(group);
  roots.set(group, made);
  return made;
};

const decodeWords = Schema.decodeUnknownSync(Schema.Array(Schema.String));

/** The words a command's grammar collected for the operand that takes only those after `--`. */
const wordsAfterTerminator = (
  { afterTerminator, ...spec }: Omit<AnyCommandSpec, "decode">,
  parsed: unknown,
): ParsedInvocation["afterTerminator"] =>
  afterTerminator === undefined || Predicate.hasProperty(parsed, afterTerminator.operand) === false
    ? undefined
    : {
        words: decodeWords(parsed[afterTerminator.operand]),
        command: pathOf(spec).join(" "),
        advice: afterTerminator.advice,
      };

/**
 * Sends one parsed command to the parser's receiver: it decodes the parsed grammar with the spec's
 * `decode`. A decode failure is attributed to the command's name.
 */
const decodeAndReceive =
  ({ decode, ...spec }: AnyCommandSpec) =>
  (parsed: unknown) =>
    (decode === undefined
      ? Effect.succeed(parsed)
      : // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The grammar parsed this value, and `decode` takes what its own grammar parses.
        decode(parsed as never)
    ).pipe(
      Effect.mapError(
        (issue) =>
          new InvocationError({
            code: issue.code,
            command: pathOf(spec).join(" "),
            message: issue.message,
          }),
      ),
      Effect.flatMap((input) =>
        receive(
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- A spec's tag and its decoded input form its member of `Invocation`, which derives from the same specs.
          { _tag: spec.tag, ...(input as object) } as Invocation,
          wordsAfterTerminator(spec, parsed),
        ),
      ),
    );

/** What sending one parsed command to the receiver takes and gives. */
type Received = ReturnType<ReturnType<typeof decodeAndReceive>>;

/**
 * The handler of a built command. A command of a group also receives the flags its group's parent
 * parsed, without the parser's own symbol-keyed state; its own flags come last, so they win a name
 * the group also uses.
 */
const handlerOf =
  (spec: AnyCommandSpec) =>
  (parsed: object): Received =>
    spec.group === undefined
      ? decodeAndReceive(spec)(parsed)
      : // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The group's parent provides its context to every command under it; a group name typed as a string hides that from the compiler.
        (rootOf(spec.group).pipe(
          Effect.flatMap((shared) =>
            decodeAndReceive(spec)({ ...Object.fromEntries(Object.entries(shared)), ...parsed }),
          ),
        ) as Received);

/**
 * A built command as its parent holds it: its input is its own, it shares no flag of a group below
 * it, and its failures and needs are the receiver's.
 */
type Child = Command.Command<string, never, {}, Effect.Error<Received>, Effect.Services<Received>>;

/** The leaf command of one spec, with its help text and notes. */
const commandOf = (spec: AnyCommandSpec) => {
  const command = Command.make(wordOf(spec), spec.grammar, handlerOf(spec)).pipe(
    Command.withDescription(spec.help.description),
    Command.withExamples(spec.help.examples),
  );
  // A command without notes carries no annotation, so its help has no notes field.
  return spec.help.notes === undefined ? command : command.pipe(helpNotes(spec.help.notes));
};

/**
 * The help paragraph of a word that only holds deeper commands, such as `review` of
 * `tack docs review wait`, as their group words it.
 */
const wordHelp = (specs: ReadonlyArray<AnyCommandSpec>, path: ReadonlyArray<string>) =>
  specs
    .filter((spec) => isUnder(path, spec))
    .flatMap((spec) => spec.group?.words?.[path.slice(1).join(" ")] ?? [])[0] ?? "";

/** A word that only holds deeper commands: alone, it runs nothing and asks for its help. */
const holderOf = (specs: ReadonlyArray<AnyCommandSpec>, path: ReadonlyArray<string>): Child =>
  Command.make(path.slice(-1).join("")).pipe(
    Command.withSubcommands(childrenOf(specs, path)),
    Command.withDescription(wordHelp(specs, path)),
  );

/**
 * The commands one word below `path`, in the order of `specs`: a spec whose path ends there is a
 * leaf, or the bare command of the group its longer paths form; a group with no bare command, such
 * as `script`, is the one its commands name, and a word without a spec inside a group holds the
 * deeper ones.
 */
const childrenOf = (
  specs: ReadonlyArray<AnyCommandSpec>,
  path: ReadonlyArray<string>,
): ReadonlyArray<Child> =>
  [
    ...new Set(
      specs.flatMap((spec) =>
        isUnder(path, spec) === true ? pathOf(spec).slice(path.length, path.length + 1) : [],
      ),
    ),
  ].flatMap((word) => {
    const below = [...path, word];
    const deeper = specs.filter((spec) => isUnder(below, spec));
    const bare = specs.find((spec) => pathOf(spec).join(" ") === below.join(" "));
    if (bare === undefined)
      return path.length === 0
        ? groupsOf(deeper).map((group) => parentOf(specs, group))
        : [holderOf(specs, below)];
    return [deeper.length > 0 ? groupOf(specs, bare) : commandOf(bare)];
  });

/** The groups some commands name, each once. */
const groupsOf = (specs: ReadonlyArray<AnyCommandSpec>): ReadonlyArray<GroupSpec> => [
  ...new Set(specs.map(({ group }) => group).filter(Predicate.isNotUndefined)),
];

/**
 * The parent of a group that has no bare command, such as `tack script`: it holds the commands
 * whose paths start with the group's name, and its bare word asks for its help.
 */
const parentOf = (specs: ReadonlyArray<AnyCommandSpec>, group: GroupSpec): Child =>
  rootOf(group).pipe(
    Command.withSubcommands(childrenOf(specs, [group.name])),
    Command.withDescription(group.description ?? ""),
  );

/**
 * The command group a bare spec heads, such as `tack adapter` or `tack upgrade`: the bare command
 * runs, each spec one word deeper is a subcommand, and `list` and `ls` are spellings of a bare
 * command that lists.
 */
const groupOf = (specs: ReadonlyArray<AnyCommandSpec>, bare: AnyCommandSpec): Child => {
  const children = childrenOf(specs, pathOf(bare));
  // Only a bare command that lists takes `list` and `ls` as other spellings, unless it opts out.
  const aliases =
    bare.tag.endsWith("-list") && bare.listSpellings !== false
      ? [listAlias(bare.grammar, handlerOf(bare))]
      : [];
  // A group's own bare command takes only the shared flags, which its parent parses; one inside a
  // group, such as `script history`, parses its own grammar as a leaf does.
  if (bare.group === undefined || pathOf(bare).length > 1)
    return Command.make(wordOf(bare), bare.grammar, handlerOf(bare)).pipe(
      Command.withSubcommands([...children, ...aliases]),
      Command.withDescription(bare.help.description),
      Command.withExamples(bare.help.examples),
    );
  return rootOf(bare.group).pipe(
    Command.withHandler((shared) => decodeAndReceive(bare)(shared)),
    Command.withSubcommands([...children, listAlias({}, handlerOf(bare))]),
    Command.withDescription(bare.help.description),
    Command.withExamples(bare.help.examples),
  );
};

/**
 * The specs of the commands the extensions enabled on this machine leave in the grammar, with the
 * flags they contribute.
 */
const specsFor = (enabled: ReadonlySet<ExtensionId>): ReadonlyArray<AnyCommandSpec> =>
  commandSpecs
    .filter(({ owner }) => owner === "core" || enabled.has(owner))
    .map((spec) => (spec.tag === sync.tag ? syncFor(enabled) : spec));

const makeTree = (enabled: ReadonlySet<ExtensionId>) =>
  rootCommand.pipe(Command.withSubcommands(childrenOf(specsFor(enabled), [])));

const trees = new Map<string, ReturnType<typeof makeTree>>();

/**
 * The complete Tack command grammar for the extensions enabled on this machine, built from the specs.
 * The parser runs it, and help describes it, so the published grammar cannot drift from the accepted
 * one.
 */
export const tackCommandFor = (enabled: ReadonlySet<ExtensionId>) => {
  const key = [...enabled].sort().join(",");
  const tree = trees.get(key) ?? makeTree(enabled);
  trees.set(key, tree);
  return tree;
};
