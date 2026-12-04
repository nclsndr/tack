/**
 * The operation map printed by `tack --help`: every executable operation once, grouped by task, from
 * the help row of each spec. Commands that share a row hold the same row.
 */
import {
  type AnyCommandSpec,
  commandPathOf,
  type HelpRow,
  helpGroupTitles,
  modeOf,
} from "@tackup/definitions";
import { commandSpecs } from "../commands/command-specs.ts";
import { MutationModeSchema, type MutationMode } from "../commands/operation-contract.ts";

/** One map row: the operations it covers, as `tack` command paths, and how it is written. */
type MapRow = {
  /** The command paths, without `tack`, that the row covers; every one has the row's mode. */
  readonly operations: ReadonlyArray<string>;
  readonly usage: string;
  readonly mode: MutationMode;
  readonly summary: string;
};

/** A task heading and its rows. */
export type MapGroup = { readonly title: string; readonly rows: ReadonlyArray<MapRow> };

/** The word the map prints for each mode, and what the legend says it means. */
export const mapModeWords = {
  "read-only": { word: "read", meaning: "changes nothing" },
  immediate: { word: "now", meaning: "saves at once" },
  "preview-apply": { word: "plan", meaning: "previews; add --apply to write" },
  execute: { word: "run", meaning: "executes a declared script" },
  conditional: {
    word: "conditional",
    meaning: "may save at once; see the command help conditions",
  },
} as const satisfies Record<MutationMode, { readonly word: string; readonly meaning: string }>;

/**
 * How help prints a mode wherever it names one: the map word in parentheses, `(plan)`, so that
 * neither a reader nor an agent takes it for one more word of the command beside it.
 */
export const modeMarker = (mode: MutationMode): string => `(${mapModeWords[mode].word})`;

/**
 * The legend of a map, one entry per mode in the order the modes are declared, for each mode one
 * of its rows has: `run` shows only while a command that runs a script does.
 */
export const mapModesOf = (map: ReadonlyArray<MapGroup>) =>
  MutationModeSchema.literals
    .filter((mode) => map.some(({ rows }) => rows.some((row) => row.mode === mode)))
    .map((mode) => ({ mode, ...mapModeWords[mode] }));

const pathOf = (spec: AnyCommandSpec) => commandPathOf(spec.tag, spec.path);

/** The mode of the command at `path`, without `tack`; none for a pure group or an unknown path. */
export const modeAtPath = (path: ReadonlyArray<string>): MutationMode | undefined => {
  const spec = commandSpecs.find((candidate) => pathOf(candidate).join(" ") === path.join(" "));
  return spec === undefined ? undefined : modeOf(spec.writes);
};

/** One row of the map, from the specs that share it; every one has the row's mode. */
const mapRow = (row: HelpRow, specs: ReadonlyArray<AnyCommandSpec>): MapRow => ({
  operations: specs.map((spec) => pathOf(spec).join(" ")),
  usage: row.usage,
  mode: modeOf(specs[0]?.writes ?? "nothing"),
  summary: row.summary,
});

/** The operation map of some commands: the groups in reading order, each row where it first occurs. */
const operationMapOf = (specs: ReadonlyArray<AnyCommandSpec>): ReadonlyArray<MapGroup> =>
  Object.entries(helpGroupTitles).flatMap(([group, title]) => {
    const inGroup = specs.filter((spec) => spec.help.row.group === group);
    const rows = [...new Set(inGroup.map((spec) => spec.help.row))];
    return rows.length === 0
      ? []
      : [
          {
            title,
            rows: rows.map((row) =>
              mapRow(
                row,
                inGroup.filter((spec) => spec.help.row === row),
              ),
            ),
          },
        ];
  });

/** The operation map of a grammar whose top-level commands are `available`. */
export const operationMapFor = (available: ReadonlySet<string>): ReadonlyArray<MapGroup> =>
  operationMapOf(commandSpecs.filter((spec) => available.has(pathOf(spec)[0] ?? "")));
