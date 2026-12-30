import { Option } from "effect";
import type { HelpPayloadSchema } from "../commands/index.ts";
import { argvLine } from "../../domain/hints/next-commands.ts";
import type { HumanView } from "./human-view.ts";
import type { Style } from "./style.ts";
import { mapModesOf, mapModeWords, modeAtPath, modeMarker, operationMapFor } from "./help-map.ts";
import { cell, flow, paragraph, table, type Cell } from "./text.ts";
import {
  diagnosticLines,
  factRows,
  headerLines,
  hintLines,
  sections,
  withoutPayload,
} from "./view.ts";

type Help = typeof HelpPayloadSchema.Type;

/**
 * The flags the root command declares for every operation. Only the root help lists them; an
 * operation's help shows its own flags. A test checks this list against the root help payload.
 */
export const rootFlagNames: ReadonlyArray<string> = ["json", "state-dir", "version"];

/**
 * The widest usage that names a flag's choices inline, such as `--kind <skill|agent|script|docs>`.
 * A longer list would widen the flag column until the table stacks every flag over its description.
 */
const inlineChoicesWidth = 36;

type Flag = Help["flags"][number];

/** The choices of a flag whose usage would be too wide to name them inline; none otherwise. */
const trailingChoices = (flag: Flag) =>
  flag.choices !== undefined &&
  `--${flag.name} <${flag.choices.join("|")}>`.length > inlineChoicesWidth
    ? flag.choices
    : undefined;

const flagUsage = (flag: Flag) =>
  flag.type === "boolean"
    ? `--${flag.name}`
    : `--${flag.name} <${
        flag.choices === undefined
          ? flag.type
          : trailingChoices(flag) === undefined
            ? flag.choices.join("|")
            : "choice"
      }>`;

const flagDescription = (flag: Flag) => {
  const choices = trailingChoices(flag);
  const description = flag.description ?? "";
  return choices === undefined ? description : `${description}; one of ${choices.join(", ")}`;
};

const flagRows = (flags: Help["flags"], style: Style): ReadonlyArray<ReadonlyArray<Cell>> =>
  flags.map((flag) => [
    cell(
      `${flagUsage(flag)}${flag.required ? " (required)" : ""}`,
      flag.required ? style.yellow : undefined,
    ),
    cell(flagDescription(flag)),
  ]);

const block = (
  title: string,
  rows: ReadonlyArray<ReadonlyArray<Cell>>,
  style: Style,
): ReadonlyArray<string> | undefined =>
  rows.length === 0 ? undefined : [style.bold(title), ...table(rows, { width: style.width })];

/**
 * The next commands for a group's help page: the help of every subcommand, since a group's
 * subcommands are alternatives rather than steps. The root has none.
 */
const nextCommands = (help: Help): ReadonlyArray<string> =>
  help.commandPath.length === 0
    ? []
    : help.subcommands.map(({ name }) => argvLine(["tack", ...help.commandPath, name, "--help"]));

/** The root help page body after the description: usage, the legend and the operation map. */
const mapLines = (style: Style, available: ReadonlySet<string>): ReadonlyArray<string> => [
  ...factRows(
    [
      ["Usage", [cell("tack [--json] [--state-dir <dir>] <command> [flags]")]],
      ["Help", [cell("tack <command> --help shows the flags and examples of one command")]],
    ],
    style,
  ),
  "",
  style.bold("Modes"),
  ...table(
    mapModesOf(operationMapFor(available)).map(({ mode, meaning }) => [
      cell(modeMarker(mode)),
      cell(meaning),
    ]),
    { width: style.width },
  ),
  ...operationMapFor(available).flatMap(({ title, rows }) => [
    "",
    style.bold(title),
    ...table(
      rows.map(({ usage, mode, summary }) => [
        cell(usage),
        cell(modeMarker(mode), style.dim),
        cell(summary),
      ]),
      { width: style.width },
    ),
  ]),
  "",
  ...factRows(
    [
      [
        "Target",
        [
          cell(
            "--project <name> takes a registered project name, not a path; --user and --all widen it. Without them, most commands use the project containing the current directory; pick include, exclude and remove, profile enable, disable and apply, and bundle apply need --project or --user.",
          ),
        ],
      ],
      [
        "Source",
        [
          cell(
            "a source is named by its folder path, its registration ID or its label; label:name names a profile or an imported skill it holds, such as tools:ci. A word spelled like a path is a path.",
          ),
        ],
      ],
      [
        "Output",
        [
          cell(
            `text by default. --json prints one envelope for programs; its payload is stable only for init, status, sync, doctor, upgrade${available.has("docs") ? ", docs review wait" : ""} and --version.`,
          ),
        ],
      ],
    ],
    style,
  ),
];

/** The marked mode of a group's subcommand, dimmed like the map's; blank for a pure group. */
const subcommandModeCell = (path: ReadonlyArray<string>, style: Style): Cell => {
  const mode = modeAtPath(path);
  return mode === undefined ? cell("") : cell(modeMarker(mode), style.dim);
};

/** The titled `term  meaning` blocks a command declares, such as what each status value means. */
const noteBlocks = (help: Help, style: Style): ReadonlyArray<ReadonlyArray<string>> =>
  (help.notes ?? []).map(({ title, rows }) => [
    style.bold(title),
    ...table(
      rows.map(({ term, text }) => [cell(term), cell(text)]),
      { width: style.width },
    ),
  ]);

/** Renders `help` and `--help` as a one-screen summary of a command path. */
export const renderHelp: HumanView<"help"> = (envelope, { result }, style) =>
  Option.match(result, {
    onNone: () => withoutPayload(envelope, undefined, style),
    onSome: (help) => {
      const isRoot = help.commandPath.length === 0;
      // The root help lists the root flags once; a command's help shows only its own.
      const shownFlags = isRoot
        ? help.flags
        : help.flags.filter(({ name }) => rootFlagNames.includes(name) === false);
      return sections(
        headerLines(envelope, isRoot ? "root" : help.commandPath.join(" "), style),
        paragraph(help.description, { width: style.width }),
        isRoot
          ? mapLines(style, new Set(help.subcommands.map(({ name }) => name)))
          : factRows(
              [
                ["Usage", [cell(help.usage)]],
                ...(help.mutation === undefined
                  ? []
                  : [
                      [
                        "Mode",
                        [
                          cell(modeMarker(help.mutation), style.dim),
                          cell(mapModeWords[help.mutation].meaning),
                        ],
                      ] as const,
                    ]),
              ],
              style,
            ),
        block(
          "Arguments",
          help.arguments.map((argument) => [
            cell(
              `<${argument.name}>${argument.variadic ? "..." : ""}${argument.required ? "" : " (optional)"}`,
            ),
            cell(argument.description ?? ""),
          ]),
          style,
        ),
        isRoot
          ? undefined
          : block(
              "Commands",
              help.subcommands.map((subcommand) => [
                cell(subcommand.name),
                subcommandModeCell([...help.commandPath, subcommand.name], style),
                cell(subcommand.description),
              ]),
              style,
            ),
        block("Flags", flagRows(shownFlags, style), style),
        help.examples.length === 0
          ? undefined
          : [
              style.bold("Examples"),
              ...help.examples.flatMap((example) => [
                ...flow(
                  example.command.split(" ").map((word) => cell(word, style.cyan)),
                  { width: style.width, indent: 2, hang: 4, continuation: " \\", keepWords: true },
                ),
                ...(example.description === undefined
                  ? []
                  : paragraph(example.description, {
                      width: style.width,
                      indent: 4,
                      paint: style.dim,
                    })),
              ]),
            ],
        ...noteBlocks(help, style),
        diagnosticLines(envelope.diagnostics, style),
        hintLines(nextCommands(help), style),
      );
    },
  });
