import type {
  MountAction,
  MountOutcome,
  MountLink,
  MountPendingRemoval,
  MountPlan,
} from "../../domain/links/mount-schema.ts";
import type {
  RemovalAction,
  RemovalActionOutcome,
  RemovalPlan,
  RemovalResult,
  RemovalScope,
} from "../../domain/reconciliation/removal-schema.ts";
import { compareCodeUnits } from "@tackup/definitions";
import type {
  ManagedLinkEvidence,
  ManagedLinkTarget,
} from "../../domain/links/managed-link-schema.ts";
import type { ReportedPendingRemoval as PendingRemoval } from "../../domain/links/pending-removal-schema.ts";
import { destinationPlace } from "../../domain/status/destination-place.ts";
import type { AdapterDisablementPlan } from "../../features/removal/adapter-disablement.ts";
import type { Style } from "./style.ts";
import { cell, flow, paragraph, table, tableRows, type Cell, type Paint } from "./text.ts";
import {
  addressText,
  capRows,
  issueLines,
  plural,
  projectsWithSeveralRoots,
  readByText,
  type Issue,
} from "./view.ts";

/**
 * One row of a removal block: its cells (what happens, to which path, about which resource), the
 * sentences under it and the issue that made it fail. Every row of one block has the same cells.
 */
export type Row = {
  readonly cells: ReadonlyArray<Cell>;
  readonly notes: ReadonlyArray<string>;
  readonly paintNotes: Paint;
  readonly issue?: Issue;
};

/**
 * Lays the rows of one block out as one table, so they share their columns, with each row's notes
 * wrapped under it.
 */
export const rowLines = (rows: ReadonlyArray<Row>, style: Style): ReadonlyArray<string> => {
  const groups = tableRows(
    rows.map((row) => row.cells),
    { width: style.width },
  );
  return rows.flatMap((row, index) => [
    // The table's lines for this row: one group per row, in row order.
    ...groups.slice(index, index + 1).flat(),
    ...row.notes.flatMap((note) =>
      paragraph(note, { width: style.width, indent: 6, paint: row.paintNotes }),
    ),
    ...(row.issue === undefined ? [] : issueLines(row.issue, 6, style)),
  ]);
};

/** How a removal row reads: the symbol and word of the action or of its outcome. */
const removalVerb = (action: RemovalAction) =>
  action._tag === "remove" ? "remove" : action._tag === "retire" ? "forget" : "blocked";

const targetLabel = (target: ManagedLinkTarget) =>
  target._tag === "project-root" ? `project ${target.projectName}` : "user";

const pendingAnnotation = (pending: PendingRemoval | undefined) =>
  pending === undefined ? [] : [`pending (${pending.cause})`];

const pendingNotes = (pending: PendingRemoval | undefined) =>
  pending?.lastResult === undefined
    ? []
    : [`last attempt ${pending.lastResult._tag}: ${pending.lastResult.message}`];

/** Where the link of a row is, and the target its detail names when the place does not. */
type NamedPlace = { readonly place: string; readonly target?: string };

/** Names the link of a row: an action of a cleanup, or the removal it still owes. */
type LinkNamer = (link: Pick<RemovalAction, "destinationPath" | "evidence">) => NamedPlace;

/** Names each link by its path, and by its target too when `showTarget`. */
export const linkPaths =
  (showTarget: boolean, style: Style): LinkNamer =>
  ({ destinationPath, evidence: { target } }) => ({
    place: style.path(destinationPath),
    ...(showTarget ? { target: targetLabel(target) } : {}),
  });

/**
 * Names each link of one cleanup as `status` does, `app:.claude/skills/review`. In a project the
 * cleanup reaches through several roots, its path and its target name it, to tell the roots apart.
 */
export const linkPlaces = (plan: RemovalPlan, style: Style): LinkNamer => {
  const severalRoots = projectsWithSeveralRoots(
    plan.actions.map(({ evidence }) => evidence.target),
  );
  const byPath = linkPaths(true, style);
  return (link) => {
    const { target } = link.evidence;
    const place =
      target._tag === "project-root" && severalRoots.has(target.projectName)
        ? undefined
        : destinationPlace({ destinationPath: link.destinationPath, target });
    return place === undefined ? byPath(link) : { place };
  };
};

const actionDetail = (
  action: RemovalAction,
  pending: PendingRemoval | undefined,
  { target }: NamedPlace,
  style: Style,
) =>
  [
    addressText(action.evidence.address, style),
    action.evidence.adapter,
    ...(target === undefined ? [] : [target]),
    ...pendingAnnotation(pending),
  ].join(" · ");

const previewRow = (
  action: RemovalAction,
  pending: PendingRemoval | undefined,
  named: NamedPlace,
  style: Style,
): Row => {
  const lead =
    action._tag === "remove"
      ? cell(`− ${removalVerb(action)}`, style.red)
      : action._tag === "retire"
        ? cell(`· ${removalVerb(action)}`, style.dim)
        : cell(`! ${removalVerb(action)}`, style.yellow);
  return {
    cells: [lead, cell(named.place), cell(actionDetail(action, pending, named, style), style.dim)],
    notes: [
      ...(action._tag === "blocked" ? [`blocked: ${action.message}`] : []),
      ...(action._tag === "remove" && action.alsoReachedBy !== undefined
        ? [
            `also reached by ${action.alsoReachedBy.join(", ")} through a directory alias; they lose this link too`,
          ]
        : []),
      ...pendingNotes(pending),
    ],
    paintNotes: action._tag === "blocked" ? style.yellow : style.dim,
  };
};

const outcomeRow = (
  outcome: RemovalActionOutcome,
  pending: PendingRemoval | undefined,
  named: NamedPlace,
  style: Style,
): Row => ({
  cells: [
    outcome._tag === "applied"
      ? cell("✓ applied", style.green)
      : outcome._tag === "failed"
        ? cell("✗ failed", style.red)
        : cell("− skipped", style.yellow),
    cell(removalVerb(outcome.action)),
    cell(named.place),
    cell(actionDetail(outcome.action, pending, named, style), style.dim),
  ],
  notes: outcome._tag === "skipped" ? [`skipped: ${outcome.reason}`] : [],
  paintNotes: style.yellow,
  ...(outcome._tag === "failed" ? { issue: { code: outcome.code, message: outcome.message } } : {}),
});

// Docs links

const docsDetail = (evidence: MountLink, style: Style) =>
  `${addressText({ sourceRegistrationId: evidence.resource.sourceRegistrationId, kind: "docs", name: evidence.resource.name }, style)} · project ${evidence.projectName}`;

const docsPreviewRow = (action: MountAction, style: Style): Row => ({
  cells: [
    action.action === "create"
      ? cell(`+ ${action.action}`, style.green)
      : action.action === "remove"
        ? cell(`− ${action.action}`, style.red)
        : action.action === "keep"
          ? cell(`· ${action.action}`, style.dim)
          : cell(`! ${action.action}`, style.yellow),
    cell(style.path(action.evidence.destinationPath)),
    cell(docsDetail(action.evidence, style), style.dim),
  ],
  notes: action.action === "conflict" ? [`${action.action}: ${action.message}`] : [],
  paintNotes: style.yellow,
});

/** One docs row after an application, using its explicit outcome and planned action. */
const docsOutcomeRow = (outcome: MountOutcome, style: Style): Row => {
  const planned = outcome.action;
  const evidence = planned.evidence;
  const [lead, verb, notes] = ((): readonly [Cell, string, ReadonlyArray<string>] => {
    if (outcome._tag === "skipped")
      return [
        cell("− skipped", style.yellow),
        planned.action,
        ["skipped: the application stopped before this action"],
      ];
    if (outcome._tag === "applied")
      return planned.action === "keep"
        ? [cell("· kept", style.dim), "keep", []]
        : [cell("✓ applied", style.green), planned.action, []];
    return outcome._tag === "blocked"
      ? [cell("− skipped", style.yellow), "conflict", [`skipped: ${outcome.message}`]]
      : [cell("✗ failed", style.red), planned.action, [`failed: ${outcome.message}`]];
  })();
  return {
    cells: [
      lead,
      cell(verb),
      cell(style.path(evidence.destinationPath)),
      cell(docsDetail(evidence, style), style.dim),
    ],
    notes,
    paintNotes: outcome._tag === "failed" ? style.red : style.yellow,
  };
};

/** Docs rows for a preview, or for an application aligned with the actions the plan chose. */
export const docsRows = (
  planned: ReadonlyArray<MountAction>,
  applied: ReadonlyArray<MountOutcome> | undefined,
  style: Style,
): ReadonlyArray<string> =>
  rowLines(
    applied === undefined
      ? planned.map((action) => docsPreviewRow(action, style))
      : applied.map((outcome) => docsOutcomeRow(outcome, style)),
    style,
  );

/** Docs rows for the links a cleanup removes: the plan's evidence, or the application's actions. */
export const cleanupDocsRows = (
  plan: RemovalPlan,
  applied: RemovalResult | undefined,
  style: Style,
): ReadonlyArray<string> => {
  const planned = plan.mountActions ?? [];
  return applied === undefined
    ? docsRows(planned, undefined, style)
    : docsRows(planned, applied.mountActions ?? [], style);
};

/** Docs counts as summary phrases: `1 docs link to create`, or `1 docs link created`. */
export const docsSummary = (
  report: Pick<MountPlan, "actions">,
  applied: boolean,
): ReadonlyArray<string> => {
  const count = (action: MountAction["action"]) =>
    report.actions.filter((candidate) => candidate.action === action).length;
  const phrase = (action: MountAction["action"], preview: string, done: string) =>
    count(action) === 0
      ? []
      : [`${plural(count(action), "docs link")} ${applied ? done : preview}`];
  return [
    ...phrase("create", "to create", "created"),
    ...phrase("remove", "to remove", "removed"),
    ...phrase("keep", "unchanged", "unchanged"),
    ...(count("conflict") === 0 ? [] : [plural(count("conflict"), "docs conflict")]),
  ];
};

// Removal actions

/** The items of a list that need the operator first, then the rest, each part in its own order. */
const attentionFirst = <A>(items: ReadonlyArray<A>, needsAttention: (item: A) => boolean) => [
  ...items.filter((item) => needsAttention(item) === true),
  ...items.filter((item) => needsAttention(item) === false),
];

/**
 * The rows of one removal plan, or of its outcomes after an application: those that need the
 * operator first (blocked, failed, skipped), then the first others up to the cap, unless `details`.
 *
 * @param nameLink - How each row names its link.
 */
export const removalRows = (
  plan: RemovalPlan,
  applied: RemovalResult | undefined,
  style: Style,
  nameLink: LinkNamer,
  details: boolean,
): ReadonlyArray<string> => {
  const pendingAt = (destinationPath: string) =>
    plan.expectedPendingRemovals.find((pending) => pending.destinationPath === destinationPath);
  const { shown, more } = capRows(
    applied === undefined
      ? attentionFirst(plan.actions, (action) => action._tag === "blocked").map((action) =>
          previewRow(action, pendingAt(action.destinationPath), nameLink(action), style),
        )
      : attentionFirst(applied.actions, (outcome) => outcome._tag !== "applied").map((outcome) =>
          outcomeRow(
            outcome,
            pendingAt(outcome.action.destinationPath),
            nameLink(outcome.action),
            style,
          ),
        ),
    details,
  );
  return [...rowLines(shown, style), ...more];
};

/** What the target summary of a removal groups by: the adapter and the user or the project. */
const tallyKey = ({ adapter, target }: ManagedLinkEvidence) =>
  `${adapter}\u0000${target._tag === "user" ? "" : target.projectName}`;

/**
 * `cursor → user`, `cursor → app`, or `cursor → app (3 roots)` when the links of a group span several
 * worktrees. Any link of the group names it; `roots` counts the roots its links are in.
 */
const tallyLabel = ({ adapter, target }: ManagedLinkEvidence, roots: number) =>
  `${adapter} → ${
    target._tag === "user" ? "user" : `${target.projectName}${roots > 1 ? ` (${roots} roots)` : ""}`
  }`;

/**
 * One line per adapter and target before the rows of a removal, in the words `tack sync` heads its
 * units with: `cursor → user · 5 to remove`, `cursor → app (3 roots) · 36 removed`. The user target
 * comes before the projects of each adapter.
 */
export const targetSummaryLines = (
  plan: RemovalPlan,
  applied: RemovalResult | undefined,
  style: Style,
): ReadonlyArray<string> =>
  applied === undefined
    ? tallyLines(
        plan.actions,
        (action) => action.evidence,
        tallyKey,
        (actions) => actionPhrases(actions).join(", "),
        style,
      )
    : tallyLines(
        applied.actions,
        (outcome) => outcome.action.evidence,
        tallyKey,
        (outcomes) => outcomePhrases(outcomes).join(", "),
        style,
      );

/** `12 to keep`, or `12 kept` once applied: the links one adapter disable leaves in place. */
const keepPhrase = (count: number, applied: boolean) => `${count} ${applied ? "kept" : "to keep"}`;

/** Whether an earlier disable already kept a link: its adapter was off before this one. */
const keptEarlier = (plan: AdapterDisablementPlan, { adapter }: ManagedLinkEvidence) =>
  plan.expectedEnabledAdapters.includes(adapter) === false;

/**
 * The summary phrase of the links an adapter disable keeps. A link an earlier disable kept is no
 * work of this one, so it does not count.
 */
export const keptSummary = (
  plan: AdapterDisablementPlan,
  applied: boolean,
): ReadonlyArray<string> => {
  const count = (plan.kept ?? []).filter(
    ({ evidence }) => keptEarlier(plan, evidence) === false,
  ).length;
  return count === 0 ? [] : [keepPhrase(count, applied)];
};

/**
 * One line per adapter, target and readers for the links an adapter disable keeps, in the words of
 * {@link targetSummaryLines}: `codex → app · 12 to keep, read by cursor, opencode`, `12 kept` once
 * applied, and `12 still kept` when an earlier disable kept them.
 */
export const keptSummaryLines = (
  plan: AdapterDisablementPlan,
  applied: boolean,
  style: Style,
): ReadonlyArray<string> =>
  tallyLines(
    plan.kept ?? [],
    (item) => item.evidence,
    (evidence, item) => `${tallyKey(evidence)}\u0000${item.keptBy.join(",")}`,
    ({ length }, { evidence, keptBy }) =>
      `${
        keptEarlier(plan, evidence) ? `${length} still kept` : keepPhrase(length, applied)
      }, ${readByText(keptBy)}`,
    style,
  );

/**
 * Groups items by a key that extends the adapter and target, and writes one line per group: its
 * label, then the phrase of its members. The user target comes before the projects of each adapter.
 */
const tallyLines = <Item>(
  items: ReadonlyArray<Item>,
  evidenceOf: (item: Item) => ManagedLinkEvidence,
  keyOf: (evidence: ManagedLinkEvidence, item: Item) => string,
  phraseOf: (members: ReadonlyArray<Item>, one: Item) => string,
  style: Style,
): ReadonlyArray<string> => {
  const keyed = items.map((item) => {
    const evidence = evidenceOf(item);
    return { item, evidence, key: keyOf(evidence, item) };
  });
  // One item stands for each group: all its items share the adapter, the target and the key.
  const groups = new Map(keyed.map((entry) => [entry.key, entry] as const));
  return [...groups]
    .sort(([left], [right]) => compareCodeUnits(left, right))
    .flatMap(([key, one]) => {
      const members = keyed.filter((entry) => entry.key === key);
      const roots = new Set(members.map((entry) => entry.evidence.target.canonicalPath)).size;
      return flow(
        [
          cell(tallyLabel(one.evidence, roots), style.bold),
          cell("·", style.dim),
          ...phraseOf(
            members.map((entry) => entry.item),
            one.item,
          )
            .split(" ")
            .map((word) => cell(word)),
        ],
        { width: style.width, indent: 0, hang: 2 },
      );
    });
};

/** Whether the actions of a plan span more than one target. */
export const spansTargets = (plan: RemovalPlan) =>
  new Set(
    plan.actions.map(({ evidence }) =>
      evidence.target._tag === "user"
        ? "user"
        : `${evidence.target.projectName}\u0000${evidence.target.canonicalPath}`,
    ),
  ).size > 1;

/** One retained obligation: the place still owed a removal, what it is and why. */
const pendingRow = (
  place: string,
  detail: ReadonlyArray<string>,
  lastResult: PendingRemoval["lastResult"],
  style: Style,
): Row => ({
  cells: [cell("! pending", style.yellow), cell(place), cell(detail.join(" · "), style.dim)],
  notes: lastResult === undefined ? [] : [`last attempt ${lastResult._tag}: ${lastResult.message}`],
  paintNotes: style.yellow,
});

/**
 * Retained obligations after an application, harness links then docs mounts: what is still pending,
 * and why.
 *
 * @param nameLink - How each harness link's row names it.
 */
export const pendingRows = (
  pending: ReadonlyArray<PendingRemoval>,
  docsPending: ReadonlyArray<MountPendingRemoval>,
  nameLink: LinkNamer,
  style: Style,
): ReadonlyArray<string> =>
  rowLines(
    [
      ...pending.map((item) => {
        const { place, target } = nameLink(item);
        return pendingRow(
          place,
          [
            addressText(item.evidence.address, style),
            item.evidence.adapter,
            ...(target === undefined ? [] : [target]),
            item.cause,
          ],
          item.lastResult,
          style,
        );
      }),
      ...docsPending.map((item) =>
        pendingRow(
          style.path(item.evidence.destinationPath),
          [docsDetail(item.evidence, style), item.cause],
          item.lastResult,
          style,
        ),
      ),
    ],
    style,
  );

/** Phrases counting planned removal actions: `3 to remove`, `1 blocked`. */
const actionPhrases = (actions: ReadonlyArray<RemovalAction>) => {
  const count = (tag: RemovalAction["_tag"]) =>
    actions.filter((action) => action._tag === tag).length;
  return [
    ...(count("remove") === 0 ? [] : [`${count("remove")} to remove`]),
    ...(count("retire") === 0 ? [] : [`${count("retire")} to forget`]),
    ...(count("blocked") === 0 ? [] : [`${count("blocked")} blocked`]),
  ];
};

/** Phrases counting removal outcomes: `2 removed`, `1 failed`. */
const outcomePhrases = (outcomes: ReadonlyArray<RemovalActionOutcome>) => {
  const count = (select: (outcome: RemovalActionOutcome) => boolean) =>
    outcomes.filter(select).length;
  const removed = count(
    (outcome) => outcome._tag === "applied" && outcome.action._tag === "remove",
  );
  const forgotten = count(
    (outcome) => outcome._tag === "applied" && outcome.action._tag === "retire",
  );
  const failed = count((outcome) => outcome._tag === "failed");
  const skipped = count((outcome) => outcome._tag === "skipped");
  return [
    ...(removed === 0 ? [] : [`${removed} removed`]),
    ...(forgotten === 0 ? [] : [`${forgotten} forgotten`]),
    ...(failed === 0 ? [] : [`${failed} failed`]),
    ...(skipped === 0 ? [] : [`${skipped} skipped`]),
  ];
};

/** Summary phrases of a removal preview: `3 to remove`, `1 blocked`. */
export const removalPreviewSummary = (plan: Pick<RemovalPlan, "actions">) =>
  actionPhrases(plan.actions);

/** Summary phrases of a removal application: `2 removed`, `1 failed`. */
export const removalAppliedSummary = (result: RemovalResult) => {
  return [
    ...outcomePhrases(result.actions),
    ...(result.finalizedProject ? ["1 project registration removed"] : []),
    ...(result.pendingRemovals.length === 0
      ? []
      : [`${plural(result.pendingRemovals.length, "cleanup obligation")} still pending`]),
  ];
};

/**
 * Whether applying a removal plan would change anything: a link, a bundle revision or a reader cache
 * to remove, a record to forget, or a state that nothing blocks from going.
 */
export const removalHasChanges = (
  plan: Pick<
    RemovalPlan,
    | "actions"
    | "bundleRevisions"
    | "deletesState"
    | "mountActions"
    | "readerCaches"
    | "settingsEntries"
    | "expectedProjects"
  >,
) =>
  // A retry also finishes the roots that left these projects, even when nothing is left there, unless
  // something there still blocks it.
  ((plan.expectedProjects ?? []).length > 0 &&
    plan.actions.every((action) => action._tag !== "blocked") &&
    (plan.settingsEntries ?? []).every((file) => file.conflicts.length === 0)) ||
  (plan.deletesState === true &&
    plan.actions.length === 0 &&
    (plan.mountActions ?? []).length === 0) ||
  plan.actions.some((action) => action._tag !== "blocked") ||
  (plan.bundleRevisions?.removed ?? []).length > 0 ||
  (plan.readerCaches ?? []).length > 0 ||
  (plan.settingsEntries ?? []).some((file) => file.actions.length > 0) ||
  (plan.mountActions ?? []).some((action) => action.action === "remove");

// Scope

/** The short scope a header names for a removal plan. */
export const removalScopeText = (scope: RemovalScope): string => {
  if (scope._tag === "project-root" || scope._tag === "project")
    return `project ${scope.projectName}`;
  if (scope._tag === "selected-targets" || scope._tag === "retry-targets")
    return scope.targets.length === 1 && scope.targets[0] !== undefined
      ? targetLabel(scope.targets[0])
      : plural(scope.targets.length, "target");
  if (scope._tag === "adapter") return `adapter ${scope.adapter}`;
  return scope._tag === "maintenance" ? "pending removals" : "all managed state";
};

/**
 * A block-level `Label  text` line, such as `Scope` or `Enabled adapters`. The text wraps beside the
 * label, or under it when it is too narrow to read there.
 */
export const labelLines = (label: string, text: string, style: Style): ReadonlyArray<string> =>
  table([[cell(label, style.bold), cell(text)]], { width: style.width, indent: 0 });

const scopeLines = (text: string, style: Style) => labelLines("Scope", text, style);

/** The body block that states what a removal plan covers. */
export const removalScopeBlock = (
  scope: RemovalScope,
  containingRoot: string | undefined,
  style: Style,
  targetsHeading = "Targets",
): ReadonlyArray<string> => {
  if (scope._tag === "selected-targets" || scope._tag === "retry-targets")
    return [
      style.bold(targetsHeading),
      ...(scope.targets.length === 0
        ? ["  none"]
        : table(
            scope.targets.map((target) => [
              cell(targetLabel(target)),
              cell(style.path(target.canonicalPath)),
            ]),
            { width: style.width },
          )),
      ...(containingRoot === undefined
        ? []
        : paragraph(`selected from the containing root ${style.path(containingRoot)}`, {
            width: style.width,
            indent: 2,
            paint: style.dim,
          })),
    ];
  if (scope._tag === "project-root")
    return scopeLines(
      `root ${style.path(scope.canonicalRoot)} of project ${scope.projectName}`,
      style,
    );
  if (scope._tag === "project")
    return scopeLines(`every root of project ${scope.projectName}`, style);
  if (scope._tag === "adapter" || scope._tag === "source")
    return scopeLines("every project and the user target", style);
  return scopeLines(
    scope._tag === "maintenance"
      ? "retained cleanup of projects and roots being removed"
      : "every managed link, hook entry and retained cleanup obligation, and the generated skills and bundle payload folders",
    style,
  );
};

/**
 * The statement that opens a preview/apply view: that nothing was written, or what was applied.
 * `empty` is the full sentence for a run with nothing to report. `applyHint`, a full sentence, closes
 * a preview that reports something to write.
 */
export const statementLines = (
  applied: boolean,
  summary: ReadonlyArray<string>,
  empty: string,
  style: Style,
  applyHint?: string,
): ReadonlyArray<string> =>
  paragraph(
    `${applied ? "Applied" : "Preview only: nothing was written"}${
      summary.length === 0
        ? `. ${empty}`
        : applied
          ? `: ${summary.join(", ")}.`
          : `. ${summary.join(", ")}.${applyHint === undefined ? "" : ` ${applyHint}`}`
    }`,
    { width: style.width },
  );
