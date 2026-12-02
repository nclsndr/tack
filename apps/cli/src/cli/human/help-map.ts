/**
 * The operation map printed by `tack --help`: every executable operation once, grouped by task.
 * A test checks it against the command tree, so a new operation cannot be left off the map and a
 * row cannot name a mode the operation does not have.
 */
import { type AnyCommandSpec, commandPathOf, helpGroupTitles, modeOf } from "@tackup/definitions";
import { adapterDisable, adapterEnable, adapterList } from "../commands/adapter.ts";
import {
  docsAttach,
  docsConfigure,
  docsDetach,
  docsIcons,
  docsList,
  docsSearch,
  docsServe,
  docsTarget,
} from "../commands/docs-specs.ts";
import { catalog } from "../commands/catalog.ts";
import { check } from "../commands/check.ts";
import { doctor } from "../commands/doctor.ts";
import { extensionDisable, extensionEnable, extensionList } from "../commands/extension.ts";
import { guide } from "../commands/guide.ts";
import { importAdd, importList, importRemove } from "../commands/imports.ts";
import { pickExclude, pickInclude, pickList, pickRemove } from "../commands/pick.ts";
import { projectAdd, projectList, projectRefresh, projectRemove } from "../commands/projects.ts";
import { sourceAdd, sourceList, sourceRelocate, sourceRemove } from "../commands/sources.ts";
import { status } from "../commands/status.ts";
import { upgrade, upgradeStatus } from "../commands/upgrade.ts";
import {
  scriptHistoryClear,
  scriptHistoryList,
  scriptHistoryShow,
  scriptRun,
  scriptShow,
  types,
} from "../commands/script-specs.ts";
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
 * The legend of a map, one entry per mode in the order the modes are declared, for each mode one
 * of its rows has: `run` shows only while a command that runs a script does.
 */
export const mapModesOf = (map: ReadonlyArray<MapGroup>) =>
  MutationModeSchema.literals
    .filter((mode) => map.some(({ rows }) => rows.some((row) => row.mode === mode)))
    .map((mode) => mapModeWords[mode]);

/** The row of a built command: the usage and summary its spec declares, and its mode. */
const specRow = (spec: AnyCommandSpec): MapRow => ({
  operations: [commandPathOf(spec.tag, spec.path).join(" ")],
  usage: spec.help.row.usage,
  mode: modeOf(spec.writes),
  summary: spec.help.row.summary,
});

/** The row of the bare list commands of choices, imports and, while docs is on, docs. */
const inspectListRow: MapRow = {
  ...specRow(docsList),
  operations: [pickList, importList, docsList].flatMap((spec) => specRow(spec).operations),
};

/** The same row while docs is off: it names no docs command. */
const inspectListRowWithoutDocs: MapRow = {
  operations: ["pick", "import"],
  usage: "pick | import",
  mode: "read-only",
  summary: "bare, list choices or imported skills",
};

/** The operation map with every extension on, in reading order. */
export const operationMap: ReadonlyArray<MapGroup> = [
  {
    title: helpGroupTitles["set-up"],
    rows: [
      {
        operations: ["init"],
        usage: "init [--adapter <adapter>]...",
        mode: "immediate",
        summary:
          "set up this machine: state, agents and the built-in skills; rerun after an upgrade",
      },
      specRow(guide),
      {
        operations: ["state init"],
        usage: "state init",
        mode: "immediate",
        summary: "create Tack state",
      },
      specRow(check),
      specRow(sourceAdd),
      specRow(projectAdd),
      specRow(adapterEnable),
      specRow(extensionEnable),
    ],
  },
  {
    title: helpGroupTitles["inspect"],
    rows: [
      {
        operations: ["profile"],
        usage: "profile",
        mode: "read-only",
        summary: "bare, list the declared profiles by the SOURCE:PROFILE that apply takes",
      },
      {
        operations: ["profile inspect-bundle"],
        usage: "profile inspect-bundle <file>",
        mode: "read-only",
        summary: "read the content bundle inventory; use tack check to validate",
      },
      specRow(doctor),
      specRow(status),
      specRow(catalog),
      {
        ...specRow(adapterList),
        operations: [sourceList, projectList, adapterList].flatMap(
          (spec) => specRow(spec).operations,
        ),
      },
      specRow(extensionList),
      inspectListRow,
    ],
  },
  {
    title: helpGroupTitles["select-and-deliver"],
    rows: [
      {
        operations: ["profile save", "profile adopt", "profile export"],
        usage: "profile save|adopt|export",
        mode: "preview-apply",
        summary:
          "copy daily membership to a profile or profile members to ordinary intent; --apply confirms",
      },
      {
        operations: ["profile apply", "profile apply-bundle"],
        usage: "profile apply|apply-bundle",
        mode: "preview-apply",
        summary:
          "preview fixed inventory at a complete target; --apply writes, --force replaces intent",
      },
      {
        operations: ["explore"],
        usage: "explore",
        mode: "conditional",
        summary: "browse and edit picks and profiles in a terminal; saves after review",
      },
      {
        ...specRow(pickInclude),
        operations: [pickInclude, pickExclude, pickRemove].flatMap(
          (spec) => specRow(spec).operations,
        ),
      },
      {
        operations: ["sync"],
        usage: "sync",
        mode: "preview-apply",
        summary: "create and remove links",
      },
    ],
  },
  {
    title: helpGroupTitles["docs"],
    rows: [
      {
        ...specRow(docsAttach),
        operations: [...specRow(docsAttach).operations, ...specRow(docsDetach).operations],
      },
      specRow(docsConfigure),
      specRow(docsSearch),
      specRow(docsIcons),
      specRow(docsTarget),
      specRow(docsServe),
    ],
  },
  {
    title: helpGroupTitles["scripts"],
    rows: [
      specRow(scriptRun),
      specRow(scriptShow),
      specRow(types),
      {
        ...specRow(scriptHistoryList),
        operations: [
          ...specRow(scriptHistoryList).operations,
          ...specRow(scriptHistoryShow).operations,
        ],
      },
      specRow(scriptHistoryClear),
    ],
  },
  {
    title: helpGroupTitles["maintain"],
    rows: [
      specRow(importAdd),
      specRow(importRemove),
      specRow(sourceRelocate),
      specRow(projectRefresh),
      {
        ...specRow(sourceRemove),
        operations: [sourceRemove, projectRemove].flatMap((spec) => specRow(spec).operations),
      },
      specRow(adapterDisable),
      specRow(extensionDisable),
      {
        operations: ["state clean", "state reset"],
        usage: "state clean | state reset",
        mode: "preview-apply",
        summary: "remove managed links, or links and all state",
      },
      {
        ...specRow(upgrade),
        operations: [...specRow(upgrade).operations, ...specRow(upgradeStatus).operations],
      },
    ],
  },
];

/**
 * The operation map for a grammar whose top-level commands are `available`: a row keeps only the
 * operations whose first word is available, a row left with none goes, and so does a group. The
 * shared list row loses its docs wording with the docs commands.
 */
export const operationMapFor = (available: ReadonlySet<string>): ReadonlyArray<MapGroup> => {
  const present = (operation: string) => available.has(operation.split(" ")[0] ?? "");
  return operationMap.flatMap(({ title, rows }) => {
    const kept = rows.flatMap((row) => {
      if (row === inspectListRow && present("docs") === false) return [inspectListRowWithoutDocs];
      return row.operations.some(present) === true
        ? [{ ...row, operations: row.operations.filter(present) }]
        : [];
    });
    return kept.length === 0 ? [] : [{ title, rows: kept }];
  });
};
