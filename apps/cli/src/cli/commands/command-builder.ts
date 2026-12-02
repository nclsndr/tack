import { type AnyCommandSpec, commandPathOf, type GroupSpec } from "@tackup/definitions";
import { Effect } from "effect";
import { Command } from "effect/cli";
import { type CoreSpec, coreSpecs } from "./core-specs.ts";
import { receive } from "./invocation-receiver.ts";
import { listAlias } from "./list-alias.ts";
import { InvocationError, type Invocation } from "./model.ts";

/** The words after `tack` that select a built command. */
const pathOf = (spec: AnyCommandSpec) => commandPathOf(spec.tag, spec.path);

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

/**
 * Sends one parsed command to the parser's receiver: it decodes the parsed grammar with the spec's
 * `decode`. A decode failure is attributed to the command's name.
 */
const decodeAndReceive = (spec: AnyCommandSpec) => (parsed: unknown) =>
  (spec.decode === undefined
    ? Effect.succeed(parsed)
    : // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The grammar parsed this value, and `decode` takes what its own grammar parses.
      spec.decode(parsed as never)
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
      ),
    ),
  );

/** What sending one parsed command to the receiver takes and gives. */
type Received = ReturnType<ReturnType<typeof decodeAndReceive>>;

/**
 * The handler of a built command. A command of a group also receives the flags its group's parent
 * parsed; its own flags come last, so they win a name the group also uses.
 */
const handlerOf =
  (spec: AnyCommandSpec) =>
  (parsed: object): Received =>
    spec.group === undefined
      ? decodeAndReceive(spec)(parsed)
      : // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The group's parent provides its context to every command under it; a group name typed as a string hides that from the compiler.
        (rootOf(spec.group).pipe(
          Effect.flatMap((shared) => decodeAndReceive(spec)({ ...shared, ...parsed })),
        ) as Received);

/** The leaf command of one spec, with its help text. */
const commandOf = (spec: AnyCommandSpec) =>
  Command.make(wordOf(spec), spec.grammar, handlerOf(spec)).pipe(
    Command.withDescription(spec.help.description),
    Command.withExamples(spec.help.examples),
  );

/**
 * The command group a bare `list` spec heads, such as `tack adapter`: the bare command runs the
 * list, each spec one word deeper is a subcommand in the order of `coreSpecs`, and `list` and `ls`
 * are spellings of the bare command.
 */
export const groupCommand = (bare: Extract<CoreSpec, { readonly tag: `${string}-list` }>) => {
  const path = pathOf(bare);
  const subcommands = coreSpecs.filter(
    (spec) =>
      pathOf(spec).length === path.length + 1 &&
      path.every((word, index) => pathOf(spec)[index] === word),
  );
  const children = subcommands.map(commandOf);
  if (bare.group === undefined)
    return Command.make(wordOf(bare), bare.grammar, handlerOf(bare)).pipe(
      Command.withSubcommands([...children, listAlias(bare.grammar, handlerOf(bare))]),
      Command.withDescription(bare.help.description),
      Command.withExamples(bare.help.examples),
    );
  // A group's bare command takes only the shared flags, which its parent parses.
  return rootOf(bare.group).pipe(
    Command.withHandler((shared) => decodeAndReceive(bare)(shared)),
    Command.withSubcommands([...children, listAlias({}, handlerOf(bare))]),
    Command.withDescription(bare.help.description),
    Command.withExamples(bare.help.examples),
  );
};
