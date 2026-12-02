import { type AnyCommandSpec, commandPathOf, type GroupSpec } from "@tackup/definitions";
import { Effect } from "effect";
import { Command } from "effect/cli";
import { type CoreSpec, coreSpecs } from "./core-specs.ts";
import { EnabledExtensions } from "./enabled-extensions.ts";
import { receive } from "./invocation-receiver.ts";
import { helpNotes } from "./help-notes.ts";
import { listAlias } from "./list-alias.ts";
import { InvocationError, type Invocation } from "./model.ts";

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

/**
 * Sends one parsed command to the parser's receiver: it decodes the parsed grammar with the spec's
 * `decode`, which also reads the enabled extensions. A decode failure is attributed to the
 * command's name.
 */
const decodeAndReceive =
  ({ decode, ...spec }: AnyCommandSpec) =>
  (parsed: unknown) =>
    (decode === undefined
      ? Effect.succeed(parsed)
      : EnabledExtensions.pipe(
          Effect.flatMap((enabledExtensions) =>
            // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The grammar parsed this value, and `decode` takes what its own grammar parses.
            decode(parsed as never, { enabledExtensions }),
          ),
        )
    ).pipe(
      Effect.mapError(
        (issue) =>
          new InvocationError({
            code: issue.code,
            command: pathOf(spec).join(" "),
            message: issue.message,
            ...(issue.next === undefined ? {} : { next: issue.next }),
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
 * The commands one word below `path`, in the order of `coreSpecs`: a spec whose path ends there is
 * a leaf, and one that heads deeper specs is the bare command of their group.
 */
const childrenOf = (path: ReadonlyArray<string>): ReadonlyArray<Child> =>
  [
    ...new Set(
      coreSpecs.flatMap((spec) =>
        isUnder(path, spec) === true ? pathOf(spec).slice(path.length, path.length + 1) : [],
      ),
    ),
  ].flatMap((word) => {
    const below = [...path, word];
    const heads = coreSpecs.some((spec) => isUnder(below, spec));
    return coreSpecs
      .filter((spec) => pathOf(spec).join(" ") === below.join(" "))
      .map((spec) => (heads === true ? groupOf(spec) : commandOf(spec)));
  });

/** The top-level command of a spec that is neither a group nor in one, such as `tack types`. */
export const leafCommand = (spec: CoreSpec) => commandOf(spec);

/**
 * The parent of a group that has no bare command, such as `tack script`: it holds the commands
 * whose paths start with the group's name, and its bare word asks for its help.
 */
export const parentCommand = (group: GroupSpec) =>
  rootOf(group).pipe(
    Command.withSubcommands(childrenOf([group.name])),
    Command.withDescription(group.description ?? ""),
  );

/**
 * The command group a bare `list` spec heads, such as `tack adapter`: the bare command runs the
 * list, each spec one word deeper is a subcommand in the order of `coreSpecs`, and `list` and `ls`
 * are spellings of the bare command.
 */
const groupOf = (bare: AnyCommandSpec) => {
  const children = childrenOf(pathOf(bare));
  // Only a bare command that lists takes `list` and `ls` as other spellings, unless it opts out.
  const aliases =
    bare.tag.endsWith("-list") && bare.listSpellings !== false
      ? [listAlias(bare.grammar, handlerOf(bare))]
      : [];
  if (bare.group === undefined)
    return Command.make(wordOf(bare), bare.grammar, handlerOf(bare)).pipe(
      Command.withSubcommands([...children, ...aliases]),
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

/**
 * The command group a bare spec heads, as {@link groupOf} builds it: a bare `list` spec, such as
 * `tack adapter`, or another bare command with subcommands, such as `tack upgrade`.
 */
export const groupCommand = (bare: CoreSpec) => groupOf(bare);
