import { Option } from "effect";
import { frameView } from "./frame.ts";
import type { HumanView } from "./human-view.ts";
import { attentionOf, renderPlan, unitSections, workOf } from "./plan.ts";
import { docsSyncPart, type DocsSyncPart } from "./removal-views.ts";
import type { Style } from "./style.ts";
import { syncFlagWords } from "./sync-flags.ts";
import { wrapText } from "./text.ts";
import type {
  SyncApplicationSchema,
  SyncPlanSchema,
} from "../../domain/reconciliation/sync-schema.ts";
import { sourcesSkillName } from "../../domain/generated/sources-skill.ts";
import type { SourcesSkillReport } from "../../domain/generated/sources-skill-schema.ts";
import type {
  SettingsEntryAction,
  SettingsFileApplication,
  SettingsFilePlan,
  SkippedHook,
} from "../../domain/settings-entries/plan-schema.ts";
import { orList } from "../../domain/word-lists.ts";
import { sharedHookSettingsPath } from "../../domain/adapters/adapter-layout.ts";
import { actionResource } from "../../domain/settings-entries/planning.ts";
import { placedHandlerText } from "../../domain/settings-entries/settings-document.ts";

/**
 * The docs sections of a sync. A lone part stands as it is; among several parts, or beside the
 * harness-link plan, each part is headed by its project, and parts with nothing to show are left out
 * unless every part is empty, which is said once.
 */
const docsSections = (
  parts: ReadonlyArray<DocsSyncPart>,
  headed: boolean,
  style: Style,
): ReadonlyArray<ReadonlyArray<string>> => {
  const shown = parts.filter((part) => part.empty === false);
  if (shown.length === 0) return parts.slice(0, 1).flatMap((part) => part.body);
  if (headed === false && shown.length === 1) return shown.flatMap((part) => part.body);
  return shown.flatMap(({ project, body }) => {
    const [statement = [], ...rest] = body;
    return [
      [
        `${style.bold("Docs")}${project === undefined ? "" : style.dim(` · project ${project}`)}`,
        ...statement,
      ],
      ...rest,
    ];
  });
};

/**
 * The sources skills a sync writes: each that is stale or missing, which a preview will write and an
 * application wrote. A current one needs no line.
 */
const sourcesSkillsSection = (
  reports: ReadonlyArray<SourcesSkillReport>,
  applied: boolean,
  style: Style,
): ReadonlyArray<ReadonlyArray<string>> => {
  const written = reports.filter((report) => report.state !== "current");
  return written.length === 0
    ? []
    : [
        [
          style.bold("Sources skills"),
          ...written.map((report) => {
            const place =
              report.namespace._tag === "project"
                ? `project ${report.namespace.projectName}`
                : "user";
            // An application says what it did; a preview says why it will write.
            return applied
              ? `  wrote  ${sourcesSkillName(report.namespace)}${style.dim(` · ${place}`)}`
              : `  write  ${sourcesSkillName(report.namespace)}${style.dim(` · ${place} · ${report.state}`)}`;
          }),
        ],
      ];
};

/** What the views say of a shared hook file, which a team may commit. */
export const sharedHookFileNote =
  "Your team may commit this file: the hooks Tack writes there reach every teammate who commits it.";

/** How each entry action reads in a preview, and once applied. */
export const entryActionWords = {
  "entry-add": ["write", "wrote"],
  "entry-adopt": ["adopt", "adopted"],
  "entry-remove": ["remove", "removed"],
  "entry-replace": ["rewrite", "rewrote"],
  "entry-retire": ["forget", "forgot"],
} as const satisfies Record<SettingsEntryAction["_tag"], readonly [string, string]>;

/** Whether applying wrote one settings file: absent when nothing was applied yet. */
const fileApplied = (
  plan: SettingsFilePlan,
  applied: ReadonlyArray<SettingsFileApplication> | undefined,
) =>
  applied === undefined
    ? undefined
    : applied.some((file) => file.settingsPath === plan.settingsPath && file._tag === "applied");

/**
 * The settings entries of a sync: the changes it plans, or once applied, the changes of the files
 * it wrote. Its conflicts and the files it could not write are what needs attention.
 */
export const settingsEntryCounts = (
  plans: ReadonlyArray<SettingsFilePlan>,
  applied: ReadonlyArray<SettingsFileApplication> | undefined,
) => ({
  pending: plans
    .filter((plan) => fileApplied(plan, applied) !== false)
    .reduce((total, plan) => total + plan.actions.length, 0),
  attention:
    plans.reduce((total, plan) => total + plan.conflicts.length, 0) +
    (applied ?? []).filter((file) => file._tag === "failed").length,
});

/**
 * What a hook entry action says beyond its verb, in a preview or once `done`: why a record is
 * forgotten, each edited handler a removal leaves running, and each edited handler a rewrite
 * replaces, or writes beside as it cannot tell which handler was Tack's or as the handler does not
 * run Tack's command.
 */
const entryActionNotes = (action: SettingsEntryAction, done: boolean): ReadonlyArray<string> => {
  switch (action._tag) {
    case "entry-retire":
      return [action.reason];
    case "entry-replace":
      return [
        ...action.replaces.map(
          (placed) => `${done ? "replaced" : "replaces"} ${placedHandlerText(placed)}`,
        ),
        ...action.ambiguous.map(
          (placed) =>
            `${done ? "wrote beside: could not" : "writes beside: cannot"} tell which handler was ${placedHandlerText(placed)}`,
        ),
        ...action.beside.map(
          (placed) =>
            `${done ? "wrote beside" : "writes beside"} ${placedHandlerText(placed)}, which does not run Tack's command`,
        ),
      ];
    case "entry-remove":
      return action.left.map(
        (placed) =>
          `${done ? "left" : "leaves"} ${placedHandlerText(placed)}: changed outside Tack`,
      );
    case "entry-add":
    case "entry-adopt":
      return [];
    // Coverage skip: the exhaustive never guard cannot run for a well-typed action.
    /* v8 ignore next -- @preserve */
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
};

/** Why a harness does not get a hook: what of it the harness does not run. */
export const skipReason = (adapter: string, skipped: SkippedHook) =>
  [
    ...(skipped.events.length === 0 ? [] : [`runs no ${orList(skipped.events)} hook`]),
    ...(skipped.handlerTypes.length === 0
      ? []
      : [`runs no ${orList(skipped.handlerTypes)} handler`]),
    ...(skipped.handlerKeys.length === 0
      ? []
      : [`runs no handler with ${orList(skipped.handlerKeys)}`]),
  ]
    .map((part) => `${adapter} ${part}`)
    .join("; ");

/**
 * The hook entries a sync writes into harness settings files: each file with an action, and under
 * it each hook it writes, rewrites, adopts or removes, then each selected hook the harness does not
 * get, with what of it the harness does not run. A file applying left unwritten says so, and keeps its actions
 * in the words of a preview. Conflicts are the sync's warnings.
 */
export const hookEntriesSection = (
  plans: ReadonlyArray<SettingsFilePlan>,
  applied: ReadonlyArray<SettingsFileApplication> | undefined,
  style: Style,
): ReadonlyArray<ReadonlyArray<string>> => {
  const changed = plans.filter((plan) => plan.actions.length + plan.skipped.length > 0);
  return changed.length === 0
    ? []
    : [
        [
          style.bold("Hook entries"),
          ...changed.flatMap((plan) => {
            const written = fileApplied(plan, applied);
            return [
              `  ${style.path(plan.settingsPath)}${style.dim(` · ${plan.adapter}${written === false ? " · not written" : ""}`)}`,
              ...(plan.settingsPath === sharedHookSettingsPath(plan.adapter, plan.target)
                ? wrapText(sharedHookFileNote, style.width - 4).map(
                    (line) => `    ${style.yellow(line)}`,
                  )
                : []),
              ...plan.actions.map((action) => {
                const notes = entryActionNotes(action, written === true)
                  .map((note) => ` · ${note}`)
                  .join("");
                return `    ${entryActionWords[action._tag][written === true ? 1 : 0]}  ${actionResource(action).name}${style.dim(notes)}`;
              }),
              ...plan.skipped.map(
                (skipped) =>
                  `    skip  ${skipped.resource.name}${style.dim(` · ${skipReason(plan.adapter, skipped)}`)}`,
              ),
            ];
          }),
        ],
      ];
};

/** How a delivery's heading names what it delivers: one source everywhere, or one project. */
const deliveryWords = {
  source: {
    nothing:
      "Nothing to link: no enabled adapter or registered project takes a resource of this source.",
    planned: "What --apply links for this source in every project and for the user:",
    made: "Linked for this source in every project and for the user:",
  },
  project: {
    nothing: "Nothing to link: no enabled adapter takes a selected resource in this project.",
    planned: "What --apply links in this project:",
    made: "Linked in this project:",
  },
} as const;

/**
 * The delivery that `source add` or `project add` previews or applied, under one heading: each adapter
 * and target with a change or something that needs attention, the sources skills it writes and the
 * docs mounts it changes. A delivery with none of them says that it links nothing.
 */
export const deliverySections = (
  plan: typeof SyncPlanSchema.Type,
  applied: typeof SyncApplicationSchema.Type | undefined,
  style: Style,
  delivers: keyof typeof deliveryWords = "source",
): ReadonlyArray<ReadonlyArray<string>> => {
  const words = deliveryWords[delivers];
  const resources = plan.resources;
  const units =
    resources === null
      ? []
      : unitSections(
          {
            ...resources,
            units: resources.units.filter((unit) => workOf(unit) + attentionOf(unit) > 0),
          },
          applied?.resources ?? undefined,
          style,
        );
  const parts = plan.mounts
    .map((entry, index) => docsSyncPart(entry, applied?.mounts[index], [], style))
    .filter((part) => part.empty === false);
  const body = [
    ...units,
    ...sourcesSkillsSection(plan.sourcesSkills ?? [], applied !== undefined, style),
    ...hookEntriesSection(plan.settingsEntries ?? [], applied?.settingsEntries, style),
    ...docsSections(parts, true, style),
  ];
  const heading = style.bold("Delivery");
  const lead = (text: string) => [
    heading,
    ...wrapText(text, style.width).map((line) => style.dim(line)),
  ];
  if (body.length === 0)
    return [lead(applied === undefined ? words.nothing : "Nothing was linked.")];
  return [lead(applied === undefined ? words.planned : words.made), ...body];
};

/** The codes of the conflicts and issues that the docs rows of a sync show. */
const docsRowCodes = (
  plan: typeof SyncPlanSchema.Type,
  applied: typeof SyncApplicationSchema.Type | undefined,
): ReadonlySet<string> =>
  new Set(
    [
      ...plan.mounts.flatMap(({ actions, issues }) => [
        ...issues,
        ...actions.flatMap((action) => (action.action === "conflict" ? [action] : [])),
      ]),
      ...(applied?.mounts ?? []).flatMap(({ actions, issues }) => [
        ...issues,
        ...actions.flatMap((outcome) =>
          outcome._tag === "applied"
            ? []
            : [{ code: outcome._tag === "skipped" ? outcome.reason : outcome.code }],
        ),
      ]),
    ].map(({ code }) => code),
  );

/** Shows both parts of a sync in one frame, with every docs mount action named. */
export const renderSync: HumanView<"sync"> = (envelope, payloads, style) => {
  const plan = Option.getOrUndefined(payloads.plan);
  // A plan of another shape, such as the harness links alone, is read as a reconciliation plan.
  if (plan === undefined) return renderPlan(envelope, style);
  const applied = Option.getOrUndefined(payloads.applied);
  const flags = syncFlagWords(plan);
  const parts = plan.mounts.map((entry, index) =>
    docsSyncPart(entry, applied?.mounts[index], flags, style),
  );
  const hints = [...new Set(parts.flatMap((part) => part.hints))];
  if (plan.resources !== null)
    return renderPlan(
      { ...envelope, plan: plan.resources, applied: applied?.resources ?? null },
      style,
      flags,
      {
        body: [
          ...sourcesSkillsSection(plan.sourcesSkills ?? [], applied !== undefined, style),
          ...hookEntriesSection(plan.settingsEntries ?? [], applied?.settingsEntries, style),
          ...docsSections(parts, true, style),
        ],
        hints,
        ...settingsEntryCounts(plan.settingsEntries ?? [], applied?.settingsEntries),
      },
    );
  if (parts.length === 0)
    return frameView(envelope, style, {
      scope: "docs only",
      body: [[style.dim("No docs mounts are attached.")]],
    });
  const projects = [
    ...new Set(parts.flatMap((part) => (part.project === undefined ? [] : [part.project]))),
  ];
  // The docs rows already show each conflict and issue, so only what no row shows is left to say.
  const shown = docsRowCodes(plan, applied);
  const diagnostics = envelope.diagnostics.filter(({ code }) => shown.has(code) === false);
  return frameView({ ...envelope, diagnostics }, style, {
    scope: projects.length === 1 ? `project ${projects[0]}` : "",
    body: docsSections(parts, false, style),
    hints,
  });
};
