import { type AnyCommandSpec, commandPathOf } from "@tackup/definitions";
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

/**
 * The handler of a built command: it decodes the parsed grammar with the spec's `decode` and sends
 * the request to the parser's receiver. A decode failure is attributed to the command's name.
 */
const handlerOf = (spec: AnyCommandSpec) => (parsed: unknown) =>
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
  return Command.make(wordOf(bare), bare.grammar, handlerOf(bare)).pipe(
    Command.withSubcommands([
      ...subcommands.map(commandOf),
      listAlias(bare.grammar, handlerOf(bare)),
    ]),
    Command.withDescription(bare.help.description),
    Command.withExamples(bare.help.examples),
  );
};
