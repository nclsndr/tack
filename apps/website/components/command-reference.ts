/**
 * The command reference: which page documents each `tack` command, and the part of each command's
 * section that comes from the CLI's own grammar (`describeTree`, the tree `--help` reads). A page
 * keeps that part between two markers; `bun run commands:reference` rewrites it, and a test fails
 * until every executable command has exactly one up-to-date section on the page of its group.
 */
import { BunServices } from "@effect/platform-bun";
import { Effect } from "effect";
import { describeTree, mapModeWords } from "@tackup/cli/core";
import { type CommandGroup, commandGroups } from "./command-groups.ts";

/** The grammar of every command path, parents first, as `tack --help` reads it. */
export type CommandNode = Effect.Success<ReturnType<typeof describeTree>>[number];

/** The grammar of every command, with every extension on, so the reference lists them all. */
export const loadCommandTree = (): Promise<ReadonlyArray<CommandNode>> =>
  Effect.runPromise(describeTree().pipe(Effect.provide(BunServices.layer)));

/** A command path as one string, such as `source add`. */
const pathOf = (node: CommandNode) => node.grammar.commandPath.join(" ");

/** The commands that run: a pure group, such as `tack state`, only lists its subcommands. */
export const executableCommands = (tree: ReadonlyArray<CommandNode>) =>
  tree.filter((node) => node.grammar.executable);

/** The anchor a heading gets: lower case, punctuation dropped, spaces as hyphens. */
export const headingSlug = (heading: string) =>
  heading
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim()
    .replaceAll(/\s/gu, "-");

/**
 * Prose from the grammar, safe in MDX: flags and `tack.yaml` become code, and the characters MDX
 * or a table would read are escaped outside code. A sentence ends with a period.
 */
const prose = (text: string) => {
  const sentence = /[.!?]$/u.test(text) ? text : `${text}.`;
  return sentence
    .split(/(`[^`]*`)/u)
    .map((part, index) =>
      index % 2 === 1
        ? part.replaceAll("|", "\\|")
        : part
            .replaceAll(/[\\{}<>|*[\]]/gu, (character) => `\\${character}`)
            .replaceAll(/(^|[\s(])(--[a-z][a-z-]*|tack\.yaml)(?=[\s,.;:)]|$)/gu, "$1`$2`"),
    )
    .join("");
};

/** A Markdown table, its columns padded to their widest cell. */
const table = (header: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>) => {
  const widths = header.map((cell, column) =>
    Math.max(3, cell.length, ...rows.map((row) => (row[column] ?? "").length)),
  );
  const line = (cells: ReadonlyArray<string>) =>
    `| ${cells.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join(" | ")} |`;
  return [line(header), line(widths.map((width) => "-".repeat(width))), ...rows.map(line)].join(
    "\n",
  );
};

const argumentName = (argument: CommandNode["grammar"]["arguments"][number]) => {
  const name = `<${argument.name}>${argument.variadic ? "..." : ""}`;
  return `\`${argument.required ? name : `[${name}]`}\``;
};

const flagName = (flag: CommandNode["grammar"]["flags"][number]) =>
  `\`--${flag.name}${flag.type === "boolean" ? "" : ` <${flag.type}>`}\``;

const flagText = (flag: CommandNode["grammar"]["flags"][number]) => {
  const text = prose(flag.description ?? "");
  const values = "choices" in flag ? flag.choices : undefined;
  const choices =
    values === undefined ? "" : ` One of ${values.map((choice) => `\`${choice}\``).join(", ")}.`;
  return `${flag.required ? "Required. " : ""}${text}${choices}`;
};

/** What `--json` prints for a command: the envelope slots each run fills, and their payloads. */
const outputLine = (node: CommandNode) => {
  const runs = node.responses.map((response) => {
    const slots = Object.entries(response.slots).map(
      ([slot, kind]) => `\`${slot}\`${kind === "json" ? "" : ` (\`${kind}\`)`}`,
    );
    const filled = slots.length === 0 ? "no payload" : slots.join(" and ");
    return response.mode === "apply" ? `with \`--apply\`, ${filled}` : filled;
  });
  const stable = node.responses.some((response) =>
    Object.values(response.slots).some((kind) => kind !== "json"),
  );
  return `**Output** A text view for people. With \`--json\`, the [envelope](../automation#the-envelope) fills ${runs.join("; ")}. ${
    stable
      ? "The payload is [stable](../automation#stable-payloads): its `kind` is in parentheses."
      : "The payload has no stable schema."
  }`;
};

const exitLine =
  "**Exit codes** `0` success, `1` a partial result or a domain failure, `2` an invalid invocation or configuration, `3` a persistence or internal failure, `130` interrupted: see [Exit codes](../commands#exit-codes).";

/** The generated part of one command's section: everything the grammar says about it. */
const renderCommand = (node: CommandNode, rootFlags: ReadonlyArray<string>) => {
  const { grammar } = node;
  const mode = grammar.mutation === undefined ? undefined : mapModeWords[grammar.mutation];
  const flags = grammar.flags.filter((flag) => rootFlags.includes(flag.name) === false);
  const parts = [
    `## tack ${pathOf(node)}`,
    beginMarker(pathOf(node)),
    prose(grammar.description),
    `\`\`\`text\n${grammar.usage}\n\`\`\``,
    ...(mode === undefined ? [] : [`**Mode** \`(${mode.word})\` ${prose(mode.meaning)}`]),
    ...(grammar.arguments.length === 0
      ? []
      : [
          table(
            ["Argument", "Description"],
            grammar.arguments.map((argument) => [
              argumentName(argument),
              prose(argument.description ?? ""),
            ]),
          ),
        ]),
    ...(flags.length === 0
      ? []
      : [
          table(
            ["Flag", "Description"],
            flags.map((flag) => [flagName(flag), flagText(flag)]),
          ),
        ]),
    ...(grammar.notes ?? []).map(
      (note) =>
        `**${note.title}**\n\n${table(
          ["", ""],
          note.rows.map((row) => [`\`${row.term}\``, prose(row.text)]),
        )}`,
    ),
    outputLine(node),
    exitLine,
    ...(grammar.examples.length === 0
      ? []
      : [
          `**Examples**\n\n\`\`\`sh\n${grammar.examples
            .map((example) =>
              example.description === undefined
                ? example.command
                : `${example.command}   # ${example.description}`,
            )
            .join("\n")}\n\`\`\``,
        ]),
    endMarker,
  ];
  return parts.join("\n\n");
};

/** The marker a generated section starts with, after its heading. */
const beginMarker = (command: string) =>
  `{/* Generated from the CLI grammar: run \`bun run commands:reference\` after changing tack ${command}. */}`;

const endMarker = "{/* End of the generated part. */}";

/** Every generated section of a page: its command and its text, heading to end marker. */
export const generatedSections = (page: string) =>
  [
    ...page.matchAll(
      /^## tack (.+)\n\n\{\/\* Generated from the CLI grammar: [^\n]*\*\/\}\n[\s\S]*?\n\{\/\* End of the generated part\. \*\/\}$/gmu,
    ),
  ].map((match) => ({ command: match[1] ?? "", text: match[0] }));

/** The root flags, which every command accepts and the overview lists once. */
const rootFlagNames = (tree: ReadonlyArray<CommandNode>) =>
  tree
    .find((node) => node.grammar.commandPath.length === 0)
    ?.grammar.flags.map(({ name }) => name) ?? [];

/**
 * A page with every generated section rewritten from the grammar. A section whose command is gone
 * from the grammar is left as it is, for the test to report.
 */
export const regeneratePage = (page: string, tree: ReadonlyArray<CommandNode>) => {
  const rootFlags = rootFlagNames(tree);
  return generatedSections(page).reduce((text, section) => {
    const node = tree.find((candidate) => pathOf(candidate) === section.command);
    return node === undefined
      ? text
      : text.replace(section.text, () => renderCommand(node, rootFlags));
  }, page);
};

/** The overview's table of one group: each command, its mode and its summary, linked. */
const groupTable = (group: CommandGroup, tree: ReadonlyArray<CommandNode>) =>
  table(
    ["Command", "Mode", "What it does"],
    group.commands.map((command) => {
      const node = tree.find((candidate) => pathOf(candidate) === command);
      const mode = node?.grammar.mutation;
      const summary = (node?.grammar.description ?? "").split(/(?<=[.;:])\s/u)[0] ?? "";
      return [
        `[\`tack ${command}\`](./commands/${group.slug}#${headingSlug(`tack ${command}`)})`,
        mode === undefined ? "" : `\`(${mapModeWords[mode].word})\``,
        prose(summary.replace(/[.;:]$/u, "")),
      ];
    }),
  );

const tablesBegin =
  "{/* Generated from the CLI grammar and the command groups: run `bun run commands:reference`. */}";

/** The overview with its generated tables, one per group, rewritten. */
export const regenerateOverview = (page: string, tree: ReadonlyArray<CommandNode>) => {
  const tables = commandGroups
    .map((group) => `### [${group.title}](./commands/${group.slug})\n\n${groupTable(group, tree)}`)
    .join("\n\n");
  return page.replace(
    /\{\/\* Generated from the CLI grammar and the command groups: [^\n]*\*\/\}\n[\s\S]*?\n\{\/\* End of the generated part\. \*\/\}/u,
    () => `${tablesBegin}\n\n${tables}\n\n${endMarker}`,
  );
};
