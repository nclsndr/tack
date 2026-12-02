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
import { extensionDisable, extensionEnable, extensionList } from "../commands/extension.ts";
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

/** The legend, one entry per mode in the order the modes are declared. */
export const mapModes = MutationModeSchema.literals.map((mode) => mapModeWords[mode]);

/** The row of a built command: the usage and summary its spec declares, and its mode. */
const specRow = (spec: AnyCommandSpec): MapRow => ({
  operations: [commandPathOf(spec.tag, spec.path).join(" ")],
  usage: spec.help.row.usage,
  mode: modeOf(spec.writes),
  summary: spec.help.row.summary,
});

/** The row of the bare list commands of choices, imports and, while docs is on, docs. */
const inspectListRow: MapRow = {
  // `pick` and `import` are not built with the command builder yet.
  ...specRow(docsList),
  operations: ["pick", "import", ...specRow(docsList).operations],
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
      {
        operations: ["guide"],
        usage: "guide [<topic>]",
        mode: "read-only",
        summary: "print a guide for agents, such as onboarding; bare, list them",
      },
      {
        operations: ["state init"],
        usage: "state init",
        mode: "immediate",
        summary: "create Tack state",
      },
      {
        operations: ["check"],
        usage: "check [path...]",
        mode: "read-only",
        summary: "check sources, profile files, bundles and docs without state",
      },
      {
        operations: ["source add"],
        usage: "source add <path>",
        mode: "preview-apply",
        summary: "preview registering a source, and any tack.yaml it needs; --apply writes",
      },
      {
        operations: ["project add"],
        usage: "project add <name>",
        mode: "immediate",
        summary: "register the Git project in the current directory",
      },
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
      {
        operations: ["doctor"],
        usage: "doctor",
        mode: "read-only",
        summary: "machine-wide health; each problem names its next command",
      },
      {
        operations: ["status"],
        usage: "status",
        mode: "read-only",
        summary: "health and links of one target; --details lists every link",
      },
      {
        operations: ["catalog"],
        usage: "catalog",
        mode: "read-only",
        summary: "every resource the sources declare; --kind, --details",
      },
      {
        // `source` and `project` are not built with the command builder yet.
        ...specRow(adapterList),
        operations: ["source", "project", ...specRow(adapterList).operations],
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
        summary: "browse and edit picks, docs and profiles in a terminal; saves after review",
      },
      {
        operations: ["pick include", "pick exclude", "pick remove"],
        usage: "pick include|exclude|remove <reference>",
        mode: "immediate",
        summary: "choose a resource for one target; built-in skills are locked",
      },
      {
        operations: ["sync"],
        usage: "sync",
        mode: "preview-apply",
        summary: "create and remove links and docs mounts",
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
      {
        operations: ["script run"],
        usage: "script run <reference>",
        mode: "execute",
        summary: "run a declared script",
      },
      {
        operations: ["script show"],
        usage: "script show <reference>",
        mode: "read-only",
        summary: "a script's arguments and secrets",
      },
      {
        operations: ["types"],
        usage: "types [path]",
        mode: "preview-apply",
        summary: "editor types for a source's scripts",
      },
      {
        operations: ["script history", "script history show"],
        usage: "script history [show <run-id>]",
        mode: "read-only",
        summary: "past runs",
      },
      {
        operations: ["script history clear"],
        usage: "script history clear",
        mode: "preview-apply",
        summary: "delete past runs",
      },
    ],
  },
  {
    title: helpGroupTitles["maintain"],
    rows: [
      {
        operations: ["import add"],
        usage: "import add <location>",
        mode: "preview-apply",
        summary: "copy skills from a remote location into a source",
      },
      {
        operations: ["import remove"],
        usage: "import remove <reference>",
        mode: "preview-apply",
        summary: "delete an imported skill",
      },
      {
        operations: ["source relocate"],
        usage: "source relocate <id> <path>",
        mode: "immediate",
        summary: "point a registered source at a new folder",
      },
      {
        operations: ["project refresh"],
        usage: "project refresh",
        mode: "preview-apply",
        summary: "update a project's worktree roots and docs mounts",
      },
      {
        operations: ["source remove", "project remove"],
        usage: "source remove <source> | project remove <name>",
        mode: "preview-apply",
        summary: "unregister a source or project, its links, docs mounts and picks",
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
        operations: ["upgrade", "upgrade status"],
        usage: "upgrade [status]",
        mode: "read-only",
        summary: "the command that upgrades this Tack",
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
