import { Option } from "effect";
import type {
  StatusNamespace,
  StatusPayload,
  StatusPayloadDestination,
} from "../../domain/status/status-schema.ts";
import { profileLayerIdentity } from "../../domain/choices/profile-layer-schema.ts";
import { layerOverrides } from "../../domain/choices/selection.ts";
import { declaresNothing } from "../../domain/sources/source-inspection.ts";
import { labelClashCode } from "../../domain/sources/source-schema.ts";
import {
  resourceAddressIdentity,
  type SelectableAddress,
} from "../../domain/sources/catalog-schema.ts";
import { destinationPlace } from "../../domain/status/destination-place.ts";
import { projectIgnoreLines } from "../../domain/status/ignore-lines.ts";
import { projectHooksText } from "../../domain/status/project-hooks.ts";
import { compareCodeUnits, selectorFlags } from "@tackup/definitions";
import { collisionCommands, userExcludeCommands } from "../envelope/collision-hints.ts";
import { collisionReasons } from "../../domain/choices/selection.ts";
import { managedLinkTargetNamespace } from "../../domain/links/managed-link-schema.ts";
import { commandLine } from "../envelope/command-line.ts";
import { hookEntriesSection, stayingHints } from "./hook-entries.ts";
import type { HumanView } from "./human-view.ts";
import type { Style } from "./style.ts";
import { cell, paragraph, sanitize, table, wrapText, type Cell } from "./text.ts";
import {
  capRows,
  cappedRows,
  diagnosticLines,
  factRows,
  headerLines,
  headingLines,
  hintLines,
  linkAddressText,
  needAttention,
  plural,
  profileText,
  readByText,
  sections,
  sourceErrorCounts,
  withoutPayload,
} from "./view.ts";

type StatusAddress = {
  readonly kind: string;
  readonly name: string;
  readonly sourceRegistrationId: string;
};

/** An address as an operator names it; the style reads the catalog for the shortest form. */
const shortestAddress = (style: Style, address: StatusAddress) =>
  `${address.kind} ${style.reference(address)}`;

/** `project demo`, `user`, or `all projects and user`, as the scope reads in a sentence. */
const scopeText = (scope: StatusPayload["scope"]) =>
  scope._tag === "project"
    ? `project ${scope.projectName}`
    : scope._tag === "user"
      ? "user"
      : "all projects and user";

const destinationLabels: { readonly [K in StatusPayloadDestination["_tag"]]: string } = {
  drift: "drifted",
  "evidence-absent": "gone",
  "evidence-changed": "changed",
  "expected-absent": "missing",
  "foreign-entry": "foreign",
  "hand-made": "hand-made",
  matching: "linked",
  "observation-failed": "unreadable",
  "selection-conflict": "conflict",
  "target-missing": "no target",
  unrecorded: "unrecorded",
};

const destinationCell = (destination: StatusPayloadDestination, style: Style): Cell => {
  const label = destinationLabels[destination._tag];
  return destination._tag === "matching"
    ? cell(label, style.green)
    : destination._tag === "expected-absent" ||
        destination._tag === "evidence-absent" ||
        destination._tag === "evidence-changed" ||
        destination._tag === "hand-made" ||
        destination._tag === "unrecorded"
      ? cell(label, style.yellow)
      : cell(label, style.red);
};

/** The destination path relative to its target root, prefixed with the target it belongs to. */
const destinationText = (destination: StatusPayloadDestination, style: Style) =>
  destinationPlace(destination) ?? style.path(destination.destinationPath);

/** The candidates one destination has: every resource that wants it, as a reader names them. */
const candidates = (destination: StatusPayloadDestination, style: Style) => [
  ...new Set((destination.candidates ?? []).map((address) => style.reference(address))),
];

const destinationAddress = (destination: StatusPayloadDestination, style: Style) => {
  if (destination._tag === "selection-conflict")
    return `needed by ${candidates(destination, style).join(", ")}`;
  if (destination.address === undefined) return "";
  return destination._tag === "hand-made"
    ? `kept; Tack's ${linkAddressText(destination.address, style)} is not linked`
    : linkAddressText(destination.address, style);
};

const destinationLines = (
  report: StatusPayload,
  style: Style,
  details: boolean,
): ReadonlyArray<string> => {
  const { destinations } = report;
  if (destinations.length === 0) return [];
  const attention = destinations.filter(({ _tag }) => _tag !== "matching");
  const matching = destinations.filter(({ _tag }) => _tag === "matching");
  const linked = matching.length;
  const { shown, more } = capRows(attention, details);
  return [
    ...headingLines("Destinations", `${linked} linked, ${needAttention(attention.length)}`, style),
    ...table(
      (details ? [...shown, ...matching] : shown).map((destination) => [
        destinationCell(destination, style),
        cell(destination.adapter),
        cell(destinationText(destination, style)),
        cell(destinationAddress(destination, style), style.dim),
      ]),
      { width: style.width },
    ),
    ...more,
  ];
};

/**
 * An operator's directory alias, such as `.claude/skills` pointing at `.agents/skills`, is shown
 * once with the adapters that share it. Its links count as linked, never as foreign.
 */
const aliasLines = (report: StatusPayload, style: Style): ReadonlyArray<string> => {
  const physical = new Map<string, Map<string, string>>();
  for (const { adapter, sharing } of report.destinations) {
    if (sharing === undefined) continue;
    const adapters = physical.get(sharing.physicalDirectory) ?? new Map<string, string>();
    adapters.set(adapter, sharing.directory);
    physical.set(sharing.physicalDirectory, adapters);
  }
  if (physical.size === 0) return [];
  return [
    ...headingLines(
      "Agent harness directories",
      plural(physical.size, "shared directory", "shared directories"),
      style,
    ),
    ...table(
      [...physical].flatMap(([directory, adapters]) =>
        [...adapters].map(([adapter, logical]) => [
          cell(adapter),
          cell(
            logical === directory
              ? `${style.path(directory)} (physical)`
              : `${style.path(logical)} → ${style.path(directory)}`,
          ),
        ]),
      ),
      { width: style.width },
    ),
  ];
};

/** Why a line ends with `/`, when the docs mounts or the mounts an off extension keeps have one. */
const folderNote = (hasDocs: boolean, paths: ReadonlySet<string>) => {
  if (hasDocs) return " The docs mounts are in a folder, so their line ends with /.";
  return paths.has("/.tack/") ? " The folder .tack holds mounts, so its line ends with /." : "";
};

/**
 * Per project, the `.gitignore` lines for the links Tack keeps in it: each path from the
 * repository root, once for all of its worktrees, flush left and unwrapped so a copy works. A link
 * is a file to Git, so a line ends without `/`; a new skill is a new link, so it needs a new line.
 * A project with docs attached adds the line for its docs mounts, and the mounts of an extension
 * that is off keep theirs.
 */
const ignoreLines = (report: StatusPayload, style: Style): ReadonlyArray<ReadonlyArray<string>> =>
  [
    ...Map.groupBy(
      projectIgnoreLines(report).toSorted((left, right) =>
        compareCodeUnits(left.projectName, right.projectName),
      ),
      ({ projectName }) => projectName,
    ),
  ].map(([projectName, lines]) => {
    const paths = new Set(lines.map(({ line }) => sanitize(line)));
    return [
      style.bold(`For .gitignore in project ${projectName}`),
      ...wrapText(
        `One line per link Tack keeps in this repository. A link is a file to Git, so a line has no trailing /. A new link needs its own line.${folderNote(
          lines.some(({ docs }) => docs),
          paths,
        )}`,
        style.width - 2,
      ).map((line) => `  ${style.dim(line)}`),
      ...[...paths].toSorted(),
    ];
  });

const namespaceTitle = (namespace: StatusNamespace) =>
  namespace.namespace._tag === "project" ? `Project ${namespace.namespace.projectName}` : "User";

const undeliveredReasons: {
  readonly [K in StatusNamespace["undelivered"][number]["reason"]]: string;
} = {
  "capability-unsupported": "adapter cannot deliver this kind",
  "hook-skipped": "skipped, as Hook entries says",
  "linked-for-user": "linked for the user instead",
  "no-enabled-adapter": "no adapter enabled",
};

/** One row per undelivered resource and reason, naming every adapter it concerns. */
const undeliveredRows = (namespace: StatusNamespace, style: Style) => {
  const rows = new Map<string, { resource: string; adapters: string[]; reason: string }>();
  for (const entry of namespace.undelivered) {
    const resource = shortestAddress(style, entry.address);
    const key = `${resource}\u0000${entry.reason}`;
    const row = rows.get(key) ?? {
      adapters: [],
      reason: undeliveredReasons[entry.reason],
      resource,
    };
    if (entry.adapter !== undefined) row.adapters.push(entry.adapter);
    rows.set(key, row);
  }
  return [...rows.values()];
};

/** What selects each resource of a namespace with layers: `yours`, `default`, a profile, or a need. */
const originText = (namespace: StatusNamespace, address: SelectableAddress, style: Style) => {
  const decision = namespace.selection.decisions.find(
    (candidate) => resourceAddressIdentity(candidate.address) === resourceAddressIdentity(address),
  );
  return decision?._tag !== "selected"
    ? "dependency"
    : decision.reason === "profile"
      ? decision.profiles.map((profile) => profileText(profile, style)).join(", ")
      : decision.reason === "include"
        ? "yours"
        : "default";
};

/** One line per enabled profile: how many members it has and how many your excludes keep out. */
const layerRows = (namespace: StatusNamespace, style: Style) =>
  (namespace.layers ?? []).map((layer) => {
    const keptOut = layerOverrides(namespace.selection).filter(({ profiles }) =>
      profiles.some((profile) => profileLayerIdentity(profile) === profileLayerIdentity(layer)),
    ).length;
    return [
      cell("profiles", style.dim),
      cell(
        `${profileText(layer, style)} on: ${plural(layer.members.length, "member")}${
          keptOut === 0 ? "" : `, ${keptOut} kept out by your exclude`
        }${layer.resolution === "complete" ? "" : ` (${layer.resolution})`}`,
        layer.resolution === "complete" ? undefined : style.yellow,
      ),
    ];
  });

const selectedRows = (namespace: StatusNamespace, style: Style) => {
  if (namespace.desired.length === 0) return [[cell("selected", style.dim), cell("nothing")]];
  const byKind = new Map<string, string[]>();
  for (const address of namespace.desired) {
    const names = byKind.get(address.kind) ?? [];
    const name = style.reference(address);
    names.push(
      namespace.layers === undefined ? name : `${name} (${originText(namespace, address, style)})`,
    );
    byKind.set(address.kind, names);
  }
  return [...byKind].map(([kind, names]) => [
    cell(`selected ${kind}`, style.dim),
    cell(names.join(", ")),
  ]);
};

const namespaceLines = (namespace: StatusNamespace, style: Style): ReadonlyArray<string> => [
  ...(namespace.profile === undefined
    ? []
    : [
        `Fixed profile ${namespace.profile.application.profileName}: ${namespace.profile.application.inventory.length} retained members`,
        ...[...namespace.profile.issues, ...namespace.profile.delivery.issues].map(
          (issue) => `  ${issue}`,
        ),
      ]),
  `${style.bold(namespaceTitle(namespace))}${namespace.lifecycle === "active" ? "" : style.red("  (removing)")}`,
  ...table(
    [
      ...layerRows(namespace, style),
      ...selectedRows(namespace, style),
      ...(namespace.choices.length === 0
        ? []
        : [
            [
              cell("choices", style.dim),
              cell(
                namespace.choices
                  .map(
                    (choice) =>
                      `${choice.decision === "include" ? "+" : "−"}${shortestAddress(style, choice.address)}`,
                  )
                  .join("  "),
              ),
            ],
          ]),
      ...undeliveredRows(namespace, style).map(({ adapters, reason, resource }) => [
        cell("not delivered", style.dim),
        cell(`${resource}${adapters.length === 0 ? "" : ` → ${adapters.join(", ")}`} (${reason})`),
      ]),
    ],
    { width: style.width },
  ),
];

/** `, 1 gone or changed`: how many of the kept links or mounts are no longer as Tack made them. */
const brokenText = (broken: number) => (broken === 0 ? "" : `, ${broken} gone or changed`);

/**
 * `2 links of claude, read by cursor`: the links kept for an adapter that is off, one text per
 * adapter and readers, since a harness can read a folder in a project and not in the home.
 */
const keptLinkTexts = ({ destinations }: StatusPayload) => {
  const kept = destinations.flatMap((destination) =>
    destination.kept === undefined
      ? []
      : [
          {
            broken: destination.kept.state !== "linked",
            text: `${destination.adapter}, ${readByText(destination.kept.by)}`,
          },
        ],
  );
  return [...Map.groupBy(kept, ({ text }) => text)].map(
    ([text, links]) =>
      `${plural(links.length, "link")} of ${text}${brokenText(links.filter(({ broken }) => broken).length)}`,
  );
};

/** How many mounts the extensions that are off keep, and links the adapters; none shows no row. */
const keptFacts = (report: StatusPayload) => {
  const mounts = report.keptMounts ?? [];
  const broken = mounts.filter(({ state }) => state !== "linked").length;
  return [
    ...(mounts.length === 0
      ? []
      : [
          `${plural(mounts.length, "mount")} of ${[...new Set(mounts.map(({ owner }) => owner))].join(", ")}, off on this machine${brokenText(broken)}`,
        ]),
    ...keptLinkTexts(report),
  ].map((text, index) => [index === 0 ? "Kept" : "", [cell(text)]] as const);
};

/**
 * One line per enabled adapter: how many skills, and agents when it lists any, its harness lists
 * to the model and how many characters their descriptions add up to.
 */
const descriptionFacts = (report: StatusPayload) =>
  report.descriptions.map(
    ({ adapter, agents, characters, skills }, index) =>
      [
        index === 0 ? "Listed" : "",
        [
          cell(
            [
              `${adapter}: ${plural(skills, "skill")}`,
              ...(agents === 0 ? [] : [plural(agents, "agent")]),
              plural(characters, "description character"),
            ].join(", "),
          ),
        ],
      ] as const,
  );

const overviewLines = (
  report: StatusPayload,
  style: Style,
  details: boolean,
  labelClashes: number,
): ReadonlyArray<string> => {
  const projectHooks = details ? projectHooksText(report) : undefined;
  const unhealthySources = report.sources.filter(({ status }) => status === "unhealthy").length;
  const declaringNothing = report.sources.filter(declaresNothing).length;
  const { quarantined, takenGeneratedNames, nameClashes, unavailable } = report.catalog;
  // A label clash and a taken name are errors, whatever the sources' health.
  const errors = [
    ...(unhealthySources === 0
      ? []
      : [`${unhealthySources} of ${report.sources.length} sources unhealthy`]),
    ...sourceErrorCounts(labelClashes, takenGeneratedNames + nameClashes),
  ];
  const sourceCell =
    errors.length === 0
      ? cell(
          `${plural(report.sources.length, "source")}, all healthy${
            declaringNothing === 0 ? "" : `; ${declaringNothing} declare no resources`
          }`,
          declaringNothing === 0 ? undefined : style.yellow,
        )
      : cell(
          (unhealthySources === 0
            ? [plural(report.sources.length, "source"), ...errors]
            : errors
          ).join(", "),
          style.red,
        );
  const projects = report.projects.map((project) => {
    const unhealthy = project.roots.filter(({ health }) => health !== "healthy").length;
    return `${project.name} (${plural(project.roots.length, "root")}${unhealthy === 0 ? "" : `, ${unhealthy} unhealthy`})`;
  });
  return factRows(
    [
      [
        "Adapters",
        [
          report.enabledAdapters.length === 0
            ? cell("none enabled", style.red)
            : cell(report.enabledAdapters.join(", ")),
        ],
      ],
      ...descriptionFacts(report),
      ["Sources", [sourceCell]],
      [
        "Catalog",
        [
          cell(
            `${plural(report.catalog.resources, "resource")}${
              quarantined === 0 ? "" : `, ${plural(quarantined, "quarantined candidate")}`
            }${unavailable === 0 ? "" : `, ${plural(unavailable, "unavailable source")}`}`,
          ),
        ],
      ],
      ...(projects.length === 0 ? [] : [["Projects", [cell(projects.join(", "))]] as const]),
      ...(projectHooks === undefined ? [] : [["Project hooks", [cell(projectHooks)]] as const]),
      ...(report.imports.total === 0 && report.imports.problems.length === 0
        ? []
        : [
            [
              "Imports",
              [
                cell(
                  `${plural(report.imports.total, "imported skill")}${
                    report.imports.locallyChanged === 0
                      ? ""
                      : `, ${report.imports.locallyChanged} locally changed`
                  }${
                    report.imports.problems.length === 0
                      ? ""
                      : `, ${plural(report.imports.problems.length, "problem")}`
                  }`,
                  report.imports.problems.length === 0 ? undefined : style.yellow,
                ),
              ],
            ] as const,
          ]),
      ...(obligationCount(report) === 0
        ? []
        : [
            [
              "Pending",
              [cell(plural(obligationCount(report), "cleanup obligation"), style.yellow)],
            ] as const,
          ]),
      ...keptFacts(report),
      ["State", [cell(style.path(report.stateDirectory))]],
    ],
    style,
  );
};

/** Each mount an extension that is off keeps, with what became of one that is not as recorded. */
const keptLines = (report: StatusPayload, style: Style): ReadonlyArray<string> =>
  (report.keptMounts ?? []).flatMap(({ destinationPath, owner, state }, index) => [
    ...(index === 0 ? [style.bold("Kept mounts")] : []),
    ...paragraph(
      `${style.path(destinationPath)} (${owner}${state === "linked" ? "" : `, ${state}`})`,
      { width: style.width, indent: 2 },
    ),
  ]);

/** Why no sync plans hook entries that keep running, as the end of a sentence about their file. */
const unsyncedWhy = {
  "root-unregistered": () => "no registered project holds its root",
  "adapter-disabled": (adapter: string) => `${adapter} is not enabled`,
} as const;

/**
 * The hook entries that keep running although no sync plans them, per settings file, with why and
 * the cleanup that takes them out. Those whose removal is owed are a warning instead.
 */
const unsyncedLines = (report: StatusPayload, style: Style): ReadonlyArray<string> =>
  (report.unsyncedHookEntries ?? [])
    .flatMap(({ settingsPath, adapter, target, hooks, reason }) =>
      reason === "root-handed-off"
        ? []
        : [
            {
              settingsPath,
              hooks,
              why: unsyncedWhy[reason](adapter),
              clean: commandLine(
                "state-clean",
                ...(reason === "root-unregistered" ? ["--all"] : selectorFlags(target)),
              ),
            },
          ],
    )
    .flatMap(({ settingsPath, hooks, why, clean }, index) => [
      ...(index === 0 ? [style.bold("Hook entries left running")] : []),
      ...paragraph(`${style.path(settingsPath)}: ${hooks.join(", ")}`, {
        width: style.width,
        indent: 2,
      }),
      ...paragraph(
        `No sync plans them: ${why}. \`${clean}\` previews taking them out, with the links of its targets.`,
        { width: style.width, indent: 4, paint: style.dim },
      ),
    ]);

/**
 * The hooks a harness does not get and those that stay where no sync of these targets may take them
 * out, per settings file, as a sync lists them. What a sync would change is a warning instead.
 */
const keptOutHookLines = (report: StatusPayload, style: Style) =>
  hookEntriesSection(
    (report.settingsEntries ?? []).map((file) => ({ ...file, actions: [] })),
    undefined,
    style,
    false,
  );

/** The removals a status report says are owed: harness links, docs mounts and hook entries. */
const obligationCount = (report: StatusPayload) =>
  report.pendingRemovals.length +
  (report.unsyncedHookEntries ?? []).filter(({ reason }) => reason === "root-handed-off").length;

/** Diagnostics the destination rows, the catalog line and the profile lines already carry. */
const repeatedByView = (code: string) =>
  code.startsWith("destination-") ||
  code === "catalog-quarantined" ||
  code === "profile-layer-overridden" ||
  code === "selection-collision";

/** The command that addresses the first import problem of each kind. */
const importSteps = (report: StatusPayload): ReadonlyArray<string> => {
  const first = (code: StatusPayload["imports"]["problems"][number]["code"]) =>
    report.imports.problems.find((problem) => problem.code === code);
  const missing = first("import-folder-missing");
  return [
    ...(missing?.reference === undefined ? [] : [commandLine("import-remove", missing.reference)]),
    ...(first("import-folder-not-cataloged") === undefined ? [] : [commandLine("catalog")]),
    ...(first("imports-invalid") === undefined && first("import-staging-left-over") === undefined
      ? []
      : [commandLine("import-list")]),
  ];
};

/** The pick commands that resolve each selection collision, as the sync preview names them. */
const collisionSteps = (report: StatusPayload, style: Style): ReadonlyArray<string> =>
  report.destinations.flatMap((destination) => {
    if (destination._tag !== "selection-conflict") return [];
    const collision = { addresses: destination.candidates ?? [], target: destination.target };
    return collisionCommands(
      {
        ...collision,
        ...collisionReasons(report.namespaces, {
          namespace: managedLinkTargetNamespace(collision.target),
          addresses: collision.addresses,
        }),
      },
      style.source,
    );
  });

/**
 * The exclude that keeps each hand-made entry on purpose, naming the resource by its source as
 * `doctor` does, with the selector of the namespace that selected it.
 */
const handMadeSteps = (report: StatusPayload, style: Style): ReadonlyArray<string> =>
  report.destinations.flatMap((destination) =>
    destination._tag === "hand-made" && destination.address !== undefined
      ? collisionCommands(
          { addresses: [destination.address], target: destination.target },
          style.source,
        )
      : [],
  );

const nextSteps = (report: StatusPayload, style: Style): ReadonlyArray<string> => {
  // The selector flags that reproduce this status request.
  const flags = selectorFlags(report.selection.selector);
  // A skill that takes a generated name stops every sync: the check its error names is the step.
  const undelivered =
    report.catalog.takenGeneratedNames === 0 &&
    report.destinations.some(
      ({ _tag }) =>
        _tag === "expected-absent" ||
        _tag === "evidence-absent" ||
        _tag === "evidence-changed" ||
        _tag === "drift",
    );
  return [
    ...new Set([
      ...collisionSteps(report, style),
      ...(undelivered
        ? [commandLine("sync", ...flags), commandLine("sync", ...flags, "--apply")]
        : []),
      ...stayingHints(report.settingsEntries ?? []),
      ...(obligationCount(report) > 0 ? [commandLine("state-clean", "--pending", ...flags)] : []),
      ...(report.catalog.quarantined + report.catalog.unavailable > 0
        ? [commandLine("catalog")]
        : []),
      ...importSteps(report),
      ...handMadeSteps(report, style),
    ]),
  ];
};

/** Renders `status`, or `undefined` when the payload is present but is not a status report. */
export const renderStatus: HumanView<"status"> = (envelope, { result }, style, details) =>
  Option.match(result, {
    onNone: () => withoutPayload(envelope, undefined, style),
    onSome: (report) =>
      sections(
        headerLines(envelope, scopeText(report.scope), style),
        destinationLines(report, style, details),
        // A label clash is one error, whose diagnostic names every source that shares it.
        overviewLines(
          report,
          style,
          details,
          envelope.diagnostics.filter(({ code }) => code === labelClashCode).length,
        ),
        ...report.namespaces
          .filter(
            (namespace) =>
              details || namespace.profile !== undefined || namespace.layers !== undefined,
          )
          .map((namespace) => namespaceLines(namespace, style)),
        ...(details
          ? [keptLines(report, style), aliasLines(report, style), ...ignoreLines(report, style)]
          : []),
        ...keptOutHookLines(report, style),
        unsyncedLines(report, style),
        diagnosticLines(
          (details ? envelope.diagnostics : envelope.diagnostics.slice(0, cappedRows)).filter(
            ({ code }) => !repeatedByView(code),
          ),
          style,
        ),
        hintLines(
          [
            ...new Set([
              ...envelope.next,
              ...userExcludeCommands(envelope.diagnostics, style.source),
              ...nextSteps(report, style),
            ]),
          ],
          style,
        ),
      ),
  });
