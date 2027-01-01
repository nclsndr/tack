import { Option } from "effect";
import { frameView } from "./frame.ts";
import {
  hookEntriesSection,
  settingsEntryCounts,
  stayingHints,
  undeliveredNote,
} from "./hook-entries.ts";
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
import {
  mountChanges,
  skillsToWrite,
  syncChanges,
} from "../../domain/reconciliation/sync-changes.ts";
import type { GeneratedSkillReport } from "../../domain/generated/generated-skill-schema.ts";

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
 * The guidance skills a sync writes: each that is stale or missing, which a preview will write and an
 * application wrote. A current one needs no line.
 */
const generatedSkillsSection = (
  reports: ReadonlyArray<GeneratedSkillReport>,
  applied: boolean,
  style: Style,
): ReadonlyArray<ReadonlyArray<string>> => {
  const written = skillsToWrite(reports);
  return written.length === 0
    ? []
    : [
        [
          style.bold("Generated skills"),
          ...written.map((report) => {
            const place =
              report.namespace._tag === "project"
                ? `project ${report.namespace.projectName}`
                : "user";
            // An application says what it did; a preview says why it will write.
            return applied
              ? `  wrote  ${report.name}${style.dim(` · ${place}`)}`
              : `  write  ${report.name}${style.dim(` · ${place} · ${report.state}`)}`;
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
 * and target with a change or something that needs attention, the guidance skills it writes and the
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
    ...generatedSkillsSection(plan.generatedSkills ?? [], applied !== undefined, style),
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

/** The docs links that need the operator: the conflicts of a preview, or what applying did not do. */
const docsAttention = (
  plan: typeof SyncPlanSchema.Type,
  applied: typeof SyncApplicationSchema.Type | undefined,
) =>
  applied === undefined
    ? plan.mounts.flatMap(({ actions }) => actions.filter(({ action }) => action === "conflict"))
        .length
    : applied.mounts.flatMap(({ actions }) => actions.filter(({ _tag }) => _tag !== "applied"))
        .length;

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
  if (plan.resources !== null) {
    const hookCounts = settingsEntryCounts(plan.settingsEntries ?? [], applied?.settingsEntries);
    return renderPlan(
      { ...envelope, plan: plan.resources, applied: applied?.resources ?? null },
      style,
      flags,
      {
        body: [
          ...generatedSkillsSection(plan.generatedSkills ?? [], applied !== undefined, style),
          ...hookEntriesSection(plan.settingsEntries ?? [], applied?.settingsEntries, style),
          ...docsSections(parts, true, style),
        ],
        hints: [
          // A preview's own `--apply` covers every docs link it counts.
          ...(applied === undefined ? [] : hints),
          ...stayingHints(plan.settingsEntries ?? []),
        ],
        pending:
          applied === undefined
            ? syncChanges(plan).others
            : hookCounts.pending +
              skillsToWrite(plan.generatedSkills ?? []).length +
              mountChanges(
                applied.mounts.flatMap(({ actions }) =>
                  actions.flatMap((outcome) =>
                    outcome._tag === "applied" ? [outcome.action] : [],
                  ),
                ),
              ),
        attention: hookCounts.attention + docsAttention(plan, applied),
        staying: (plan.settingsEntries ?? []).some(({ staying }) => staying !== undefined),
        undelivered: undeliveredNote(plan.settingsEntries ?? []),
      },
    );
  }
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
