import { splitOwedRemovals } from "../../domain/links/mount-schema.ts";
import { Option } from "effect";
import type {
  MountAction,
  MountApplication,
  MountOutcome,
  MountPlan,
} from "../../domain/links/mount-schema.ts";
import type { SourceRemovalPlan } from "../../features/removal/source-removal.ts";
import { userResourcesSkillName } from "../../domain/generated/user-resources-skill.ts";
import type {
  DroppedDocsAttachment,
  DroppedPick,
  DroppedProfileLayer,
} from "../../domain/reconciliation/dropped-intent-schema.ts";
import type {
  ProjectRefreshChange,
  ProjectRefreshProject,
} from "../../features/refresh/project-refresh-schema.ts";
import type { RemovalPlan, RemovalResult } from "../../domain/reconciliation/removal-schema.ts";
import { mountChanges } from "../../domain/reconciliation/sync-changes.ts";
import type { KeptHookEntries } from "../../domain/settings-entries/record-schema.ts";
import type { SelectedRemovalPlanSchema } from "../../features/removal/selected-removal.ts";
import type { DeclaredPayload } from "../commands/declarations.ts";
import type { Invocation } from "../commands/index.ts";
import type { PublicEnvelope } from "../envelope/public-outcome.ts";
import { commandLine } from "../envelope/command-line.ts";
import {
  bundleRevisionsSection,
  bundleRevisionsSummary,
  removedSources,
  withBundleLabels,
} from "./bundle-revisions.ts";
import { frameView } from "./frame.ts";
import { handMadeLines } from "./hand-made.ts";
import { hookEntriesSection, hookRemovalSummary, settingsEntryCounts } from "./hook-entries.ts";
import type { HumanView } from "./human-view.ts";
import { readerCachesSection, readerCachesSummary } from "./reader-caches.ts";
import { blockedStatusHints, leftEntryHints, retryHints, uniqueHints } from "./removal-hints.ts";
import {
  cleanupDocsRows,
  docsRows,
  docsSummary,
  keptSummary,
  keptSummaryLines,
  labelLines,
  linkPaths,
  linkPlaces,
  pendingRows,
  removalAppliedSummary,
  removalHasChanges,
  removalPreviewSummary,
  removalRows,
  removalScopeBlock,
  removalScopeText,
  rowLines,
  spansTargets,
  statementLines,
  targetSummaryLines,
  type Row,
} from "./removal-rows.ts";
import type { Style } from "./style.ts";
import { cell, flow, paragraph, type Paint } from "./text.ts";
import { headingLines, namespaceText, plural, profileText } from "./view.ts";
import { selectorFlags } from "@tackup/definitions";

// The view builder

/** The decoded plan of a preview/apply envelope, and its application once applied. */
type Slots<Tag extends Invocation["_tag"]> = {
  readonly plan: DeclaredPayload<Tag, "plan">;
  readonly applied: DeclaredPayload<Tag, "applied"> | undefined;
};

/**
 * Builds one preview/apply view. A failure carries no payload: it shows its diagnostics and the
 * commands they name as the fix. Otherwise the plan must decode, and the application too when the
 * slot is filled; either failing declines.
 */
export const removalViewOf =
  <Plan, Applied>(
    view: (
      slots: { readonly plan: Plan; readonly applied: Applied | undefined },
      envelope: PublicEnvelope,
      style: Style,
      details: boolean,
    ) => string,
  ) =>
  (
    envelope: PublicEnvelope,
    payloads: {
      readonly plan: Option.Option<Plan>;
      readonly applied: Option.Option<Applied>;
    },
    style: Style,
    details: boolean,
  ): string | undefined => {
    if (envelope.status === "failure" && envelope.plan === null && envelope.applied === null)
      return frameView(envelope, style, { body: [], hints: envelope.next });
    if (Option.isNone(payloads.plan)) return undefined;
    const plan = payloads.plan.value;
    if (envelope.applied === null)
      return view({ plan, applied: undefined }, envelope, style, details);
    return Option.isNone(payloads.applied)
      ? undefined
      : view({ plan, applied: payloads.applied.value }, envelope, style, details);
  };

/** {@link removalViewOf} for one invocation, its payloads typed by the invocation's declaration. */
const removalView = <Tag extends Invocation["_tag"]>(
  view: (slots: Slots<Tag>, envelope: PublicEnvelope, style: Style, details: boolean) => string,
): HumanView<Tag> => removalViewOf(view);

// Shared cleanup body

/** The docs links a cleanup removes, as summary phrases. */
const cleanupDocsSummary = (plan: RemovalPlan, applied: RemovalResult | undefined) =>
  applied === undefined
    ? docsSummary({ actions: plan.mountActions ?? [] }, false)
    : docsAppliedSummary(applied.mountActions ?? []);

/**
 * Summary phrases of one cleanup, as a preview or as an application. The hook entries close it,
 * counted by the files an application wrote.
 */
const cleanupSummary = (plan: RemovalPlan, applied: RemovalResult | undefined) => [
  ...(applied === undefined ? removalPreviewSummary(plan) : removalAppliedSummary(applied)),
  ...cleanupDocsSummary(plan, applied),
  ...hookRemovalSummary(plan.settingsEntries ?? [], applied?.settingsEntries),
  ...bundleRevisionsSummary(bundleRevisionsOf(plan, applied)),
  ...readerCachesSummary(plan, applied),
];

/** The bundle revisions of one cleanup; an application that removed none reports none. */
const bundleRevisionsOf = (plan: RemovalPlan, applied: RemovalResult | undefined) => ({
  plan: plan.bundleRevisions,
  applied: applied === undefined ? undefined : (applied.bundleRevisions ?? []),
});

/**
 * The count per adapter and target, the action rows (capped unless `details`), docs rows, hook
 * entries per settings file, bundle revisions, reader caches and retained obligations of one cleanup.
 *
 * @param naming - Whether the action and pending rows name a link by its path, or by its place.
 */
const cleanupBlocks = (
  plan: RemovalPlan,
  applied: RemovalResult | undefined,
  base: Style,
  details: boolean,
  naming: "path" | "place" = "path",
): ReadonlyArray<ReadonlyArray<string>> => {
  const style = withBundleLabels(base, removedSources(plan.bundleRevisions));
  const placeOf = naming === "place" ? linkPlaces(plan, style) : undefined;
  const actions = removalRows(
    plan,
    applied,
    style,
    placeOf ?? linkPaths(spansTargets(plan), style),
    details,
  );
  const docs = cleanupDocsRows(plan, applied, style);
  const pending = splitOwedRemovals(applied?.pendingRemovals ?? []);
  return [
    targetSummaryLines(plan, applied, style),
    actions.length === 0 ? [] : [style.bold("Actions"), ...actions],
    docs.length === 0 ? [] : [style.bold("Docs links"), ...docs],
    ...hookEntriesSection(plan.settingsEntries ?? [], applied?.settingsEntries, style),
    bundleRevisionsSection(bundleRevisionsOf(plan, applied), style),
    readerCachesSection(plan, applied, style),
    applied === undefined || applied.pendingRemovals.length === 0
      ? []
      : [
          style.bold("Pending cleanup"),
          ...pendingRows(pending.harness, pending.mounts, placeOf ?? linkPaths(true, style), style),
        ],
  ];
};

/** What finalizing the projects of a preview, or the roots that left them, will do once cleanup settles. */
const finalizeLines = (plan: RemovalPlan, style: Style): ReadonlyArray<string> => {
  if (!plan.finalizeProject)
    return (plan.expectedProjects ?? []).flatMap(({ name, roots }) =>
      paragraph(
        roots.length === 0
          ? `Project ${name} has no active root left: its registration is removed once all its cleanup settles.`
          : `Project ${name} lets go of the roots that left it once all their cleanup settles.`,
        { width: style.width, paint: style.dim },
      ),
    );
  const names =
    plan.scope._tag === "maintenance"
      ? (plan.expectedProjects ?? []).map((project) => project.name)
      : plan.scope._tag === "project" || plan.scope._tag === "project-root"
        ? [plan.scope.projectName]
        : [];
  return names.length === 0
    ? []
    : paragraph(
        `Registration of ${plural(names.length, "project")} ${names.join(", ")} is removed once all its cleanup settles.`,
        { width: style.width, paint: style.dim },
      );
};

// state clean, state clean --pending, state reset

type SelectedCommand = "state-clean" | "state-reset";

/** The flags that reproduce the selection a `state clean` echoes, with or without `--pending`. */
const selectionArgs = (selection: (typeof SelectedRemovalPlanSchema.Type)["selection"]) => {
  if (selection === undefined) return [];
  if (selection.selector._tag !== "bare") return selectorFlags(selection.selector);
  return selection.containingRoot === undefined ? [] : ["--cwd", selection.containingRoot.root];
};

/** How many folders of the skills Tack generated a clean removes with their last link. */
const generatedFolderLines = (folders: ReadonlyArray<string>, style: Style) =>
  folders.length === 0
    ? []
    : paragraph(
        folders.length === 1
          ? "1 generated skill folder goes with its last link."
          : `${plural(folders.length, "generated skill folder")} go with their last link.`,
        { width: style.width, paint: style.dim },
      );

const selectedRemovalView = (command: SelectedCommand) =>
  removalView<SelectedCommand>(({ plan, applied }, envelope, style, details) => {
    const selection = plan.selection;
    const summary = cleanupSummary(plan, applied);
    // A settings file that stays as it was keeps its records, and the state that holds them.
    const entriesLeft =
      settingsEntryCounts(plan.settingsEntries ?? [], applied?.settingsEntries).attention > 0;
    const stateDeleted = applied?.stateDeleted === true;
    return frameView(envelope, style, {
      scope:
        selection?.selector._tag === "bare"
          ? `project ${selection.containingRoot?.projectName ?? "unknown"}`
          : selection?.selector._tag === "all"
            ? "all projects and user"
            : removalScopeText(plan.scope),
      body: [
        statementLines(
          applied !== undefined,
          stateDeleted ? [...summary, "Tack state deleted"] : summary,
          "Nothing to remove.",
          style,
        ),
        removalScopeBlock(plan.scope, selection?.containingRoot?.root, style),
        ...(selection?.containingRoot !== undefined &&
        plan.scope._tag !== "selected-targets" &&
        plan.scope._tag !== "retry-targets"
          ? [
              paragraph(
                `selected from the containing root ${style.path(selection.containingRoot.root)}`,
                { width: style.width, paint: style.dim },
              ),
            ]
          : []),
        ...cleanupBlocks(plan, applied, style, details),
        applied === undefined ? finalizeLines(plan, style) : [],
        applied === undefined ? generatedFolderLines(plan.generatedFolders ?? [], style) : [],
        applied === undefined && plan.deletesState === true
          ? paragraph("Tack state is deleted once all this cleanup settles.", {
              width: style.width,
              paint: style.dim,
            })
          : [],
      ],
      hints: uniqueHints(
        applied === undefined
          ? [
              ...(removalHasChanges(plan)
                ? [
                    command === "state-reset"
                      ? commandLine("state-reset", ...selectionArgs(selection), "--apply")
                      : plan.scope._tag === "retry-targets" || plan.scope._tag === "maintenance"
                        ? commandLine(
                            "state-clean",
                            "--pending",
                            ...selectionArgs(selection),
                            "--apply",
                          )
                        : commandLine("state-clean", ...selectionArgs(selection), "--apply"),
                  ]
                : []),
              ...blockedStatusHints([plan]),
            ]
          : command === "state-reset"
            ? stateDeleted
              ? []
              : [commandLine("state-reset", "--apply")]
            : [
                ...retryHints([applied]),
                // A link a clean leaves is owed; its hook entries are only the clean's to take out.
                ...(plan.scope._tag !== "selected-targets"
                  ? leftEntryHints(plan, applied)
                  : entriesLeft
                    ? [commandLine("state-clean", ...selectionArgs(selection), "--apply")]
                    : []),
              ],
      ),
    });
  });

/**
 * The hooks whose settings entries a removal leaves running, one paragraph per settings file, then
 * what takes them out.
 */
const keptHookEntryLines = (
  kept: KeptHookEntries = [],
  until: string,
  style: Style,
): ReadonlyArray<string> =>
  kept.length === 0
    ? []
    : [
        ...kept.flatMap(({ settingsPath, hooks }) =>
          paragraph(
            `Hook entries stay in ${style.path(settingsPath)} and keep running: ${hooks.join(", ")}.`,
            { width: style.width },
          ),
        ),
        ...paragraph(until, { width: style.width, paint: style.dim }),
      ];

/** The cleanup that reaches the entries of any target, a removed project's included. */
const untilCleanAll = `until \`${commandLine("state-clean", "--all", "--apply")}\` takes them out with every managed link`;

// adapter disable

const enabledText = (adapters: ReadonlyArray<string>) =>
  adapters.length === 0 ? "none" : adapters.join(", ");

/** Shows `adapter disable`: the cleanup on every target and the setting it changes. */
export const adapterDisableView = removalView<"adapter-disable">(
  ({ plan, applied }, envelope, style, details) => {
    const removal = applied?.removal;
    const enabledValue =
      applied !== undefined
        ? `now ${enabledText(applied.enabledAdapters)}`
        : plan.expectedEnabledAdapters.includes(plan.adapter)
          ? `${enabledText(plan.expectedEnabledAdapters)} → ${enabledText(plan.enabledAdapters)}`
          : `${enabledText(plan.expectedEnabledAdapters)} (${plan.adapter} is not enabled)`;
    const settingChanges = plan.enabledAdapters.length !== plan.expectedEnabledAdapters.length;
    const keptLines = keptSummaryLines(plan, applied !== undefined, style);
    // Another adapter's links in this plan were kept for this one, which was their last reader. Its
    // other links can stay, in a folder that another enabled adapter's harness reads.
    const lastReaderOf = [
      ...new Set(
        plan.removal.actions.flatMap(({ evidence }) =>
          evidence.adapter === plan.adapter ? [] : [evidence.adapter],
        ),
      ),
    ];
    return frameView(envelope, style, {
      scope: `adapter ${plan.adapter}`,
      body: [
        statementLines(
          applied !== undefined,
          [...cleanupSummary(plan.removal, removal), ...keptSummary(plan, applied !== undefined)],
          "Nothing to remove.",
          style,
        ),
        [
          ...removalScopeBlock(plan.removal.scope, undefined, style),
          ...labelLines("Enabled adapters", enabledValue, style),
        ],
        lastReaderOf.length === 0
          ? []
          : paragraph(
              `The links of ${lastReaderOf.join(", ")} that no other enabled adapter's agent harness reads go too.`,
              { width: style.width, paint: style.dim },
            ),
        // The scope is every target, so each row names its own, however many the plan holds.
        ...cleanupBlocks(plan.removal, removal, style, details, "place"),
        keptLines.length === 0 ? [] : [style.bold("Kept"), ...keptLines],
        keptHookEntryLines(
          plan.hookEntriesKept,
          `They stay until ${plan.adapter} is enabled again and synced, ${untilCleanAll}, or until you remove them by hand.`,
          style,
        ),
      ],
      hints: uniqueHints(
        removal === undefined
          ? [
              ...(removalHasChanges(plan.removal) || settingChanges
                ? [commandLine("adapter-disable", plan.adapter, "--apply")]
                : []),
              ...blockedStatusHints([plan.removal]),
            ]
          : // Every target can hold links of the adapter, so a settled disable is checked everywhere.
            retryHints([removal]).length === 0
            ? [commandLine("status", "--all")]
            : retryHints([removal]),
      ),
    });
  },
);

// source remove, project remove

/** Summary phrases for the picks, docs attachments and profile layers a removal deletes. */
const intentSummary = (
  picks: ReadonlyArray<DroppedPick>,
  attachments: ReadonlyArray<DroppedDocsAttachment>,
  layers: ReadonlyArray<DroppedProfileLayer>,
  applied: boolean,
) => {
  const verb = applied ? "deleted" : "to delete";
  return [
    ...(picks.length === 0 ? [] : [`${plural(picks.length, "pick")} ${verb}`]),
    ...(attachments.length === 0
      ? []
      : [`${plural(attachments.length, "docs attachment")} ${applied ? "detached" : "to detach"}`]),
    ...(layers.length === 0 ? [] : [`${plural(layers.length, "profile layer")} ${verb}`]),
  ];
};

/** The picks, docs attachments and profile layers a removal deletes, one block each. */
const intentBlocks = (
  picks: ReadonlyArray<DroppedPick>,
  attachments: ReadonlyArray<DroppedDocsAttachment>,
  layers: ReadonlyArray<DroppedProfileLayer>,
  style: Style,
  layerName = (layer: DroppedProfileLayer) => profileText(layer, style),
): ReadonlyArray<ReadonlyArray<string>> => [
  picks.length === 0
    ? []
    : [
        style.bold("Picks"),
        ...rowLines(
          picks.map((pick): Row => ({
            cells: [
              cell(namespaceText(pick.namespace, "label")),
              cell(`${pick.address.kind} ${pick.address.name}`),
              cell(pick.decision, style.dim),
            ],
            notes: [],
            paintNotes: style.dim,
          })),
          style,
        ),
      ],
  attachments.length === 0
    ? []
    : [
        style.bold("Docs attachments"),
        ...rowLines(
          attachments.map((attachment): Row => ({
            cells: [
              cell(`project ${attachment.projectName}`),
              cell(attachment.name),
              cell(attachment.writingDefault === true ? "writing default" : "", style.dim),
            ],
            notes: [],
            paintNotes: style.dim,
          })),
          style,
        ),
      ],
  layers.length === 0
    ? []
    : [
        style.bold("Profile layers"),
        ...rowLines(
          layers.map((layer): Row => ({
            cells: [cell(namespaceText(layer.namespace, "label")), cell(layerName(layer))],
            notes: [],
            paintNotes: style.dim,
          })),
          style,
        ),
      ],
];

/** The layers of other sources that lose the members the removed source provides. */
const incompleteLayerRows = (plan: SourceRemovalPlan, style: Style): ReadonlyArray<string> => {
  const layers = plan.incompleteLayers ?? [];
  return layers.length === 0
    ? []
    : [
        style.bold("Enabled profiles that stay incomplete"),
        ...rowLines(
          layers.map((layer): Row => ({
            cells: [
              cell("!", style.yellow),
              cell(namespaceText(layer.namespace, "label")),
              cell(profileText(layer, style)),
            ],
            notes: [
              `members that no longer resolve: ${layer.members.map((member) => member.name).join(", ")}`,
            ],
            paintNotes: style.dim,
          })),
          style,
        ),
      ];
};

const profileRows = (plan: SourceRemovalPlan, style: Style): ReadonlyArray<string> =>
  plan.profileApplications.length === 0
    ? []
    : [
        style.bold("Fixed profile applications"),
        ...rowLines(
          plan.profileApplications.map((application): Row => ({
            cells: [
              cell(
                application.outcome === "dropped" ? "− drop" : "! keep",
                application.outcome === "dropped" ? style.red : style.yellow,
              ),
              cell(namespaceText(application.namespace, "label")),
              cell(application.profileName),
            ],
            notes: [
              application.outcome === "dropped"
                ? "returns to daily selection on its next sync, which can deliver other resources"
                : `members that no longer resolve: ${application.members.map((member) => member.name).join(", ")}`,
            ],
            paintNotes: style.dim,
          })),
          style,
        ),
      ];

const dependantRows = (plan: SourceRemovalPlan, style: Style): ReadonlyArray<string> =>
  plan.dependants.length === 0
    ? []
    : [
        style.bold("Dependants"),
        ...rowLines(
          plan.dependants.map((dependant): Row => ({
            cells: [
              cell("!", style.yellow),
              cell(dependant.label ?? dependant.sourceRegistrationId),
              cell(
                dependant.reason === "depends-on"
                  ? "declares this source in depends-on"
                  : "binds this source in its bundle",
                style.dim,
              ),
            ],
            notes: [
              dependant.reason === "depends-on"
                ? "its resources that require a resource of this source become blocked"
                : "it becomes unhealthy",
            ],
            paintNotes: style.dim,
          })),
          style,
        ),
      ];

/** The sync of every target, which removes the hook entries of a removed source. */
const syncEverywhere = commandLine("sync", "--all", "--apply");
const syncUser = commandLine("sync", "--user", "--apply");

/** The excludes of a guidance skill whose source Tack cannot tell, which the removal keeps. */
const excludesKeptLines = (plan: SourceRemovalPlan, style: Style): ReadonlyArray<string> =>
  (plan.excludesKept ?? []).flatMap(({ address, namespace }) =>
    paragraph(
      `The exclude of ${address.name} in ${namespaceText(namespace, "prose")} stays: Tack cannot tell whether it is this source's guidance skill.`,
      { width: style.width, paint: style.dim },
    ),
  );

/** `tack source remove`: the removal planned or done. */
export const sourceRemoveView = removalView<"source-remove">(
  ({ plan, applied }, envelope, style, details) => {
    const removal = applied?.removal;
    const name = plan.source.label ?? plan.source.id;
    const listed = plan.listedForUser === true;
    return frameView(envelope, style, {
      scope: `source ${name}`,
      body: [
        statementLines(
          applied !== undefined,
          [
            ...cleanupSummary(plan.removal, removal),
            ...intentSummary(
              plan.picks,
              plan.docsAttachments,
              plan.profileLayers,
              applied !== undefined,
            ),
            applied === undefined
              ? "1 source registration to remove"
              : "1 source registration removed",
          ],
          "Nothing to remove.",
          style,
          "Add --apply to remove the source.",
        ),
        [
          ...labelLines("Source", `${name}  ${style.path(plan.source.canonicalPath)}`, style),
          ...removalScopeBlock(plan.removal.scope, undefined, style),
        ],
        ...cleanupBlocks(plan.removal, removal, style, details),
        // The removed source has no registration left to take its label from after an apply.
        ...intentBlocks(
          plan.picks,
          plan.docsAttachments,
          plan.profileLayers,
          style,
          (layer) => `${name}/${layer.profileName}`,
        ),
        incompleteLayerRows(plan, style),
        profileRows(plan, style),
        dependantRows(plan, style),
        keptHookEntryLines(
          plan.hookEntriesKept,
          // A sync leaves a handler that another picked hook shares.
          `The next \`${syncEverywhere}\` removes those that no other picked hook needs${removal === undefined ? ", once the source is removed" : ""}.`,
          style,
        ),
        excludesKeptLines(plan, style),
        listed
          ? paragraph(
              `The skill ${userResourcesSkillName} still lists this source until the next \`${syncUser}\` rewrites it.`,
              { width: style.width, paint: style.dim },
            )
          : [],
      ],
      hints: uniqueHints(
        removal === undefined
          ? [commandLine("source-remove", name, "--apply"), ...blockedStatusHints([plan.removal])]
          : [
              ...retryHints([removal]),
              ...(plan.hookEntriesKept === undefined ? [] : [syncEverywhere]),
              ...(listed ? [syncUser] : []),
              // What the dropped profiles brought from other sources leaves at the next sync.
              ...uniqueHints(
                plan.profileLayers.map((layer) =>
                  commandLine("sync", ...selectorFlags(layer.namespace)),
                ),
              ),
            ],
      ),
    });
  },
);

/** `tack project remove`: the removal planned or done. */
export const projectRemoveView = removalView<"project-remove">(
  ({ plan, applied }, envelope, style, details) => {
    const removal = applied?.removal;
    const application = plan.profileApplication;
    return frameView(envelope, style, {
      scope: `project ${plan.project}`,
      body: [
        statementLines(
          applied !== undefined,
          [
            ...cleanupSummary(plan.removal, removal),
            ...intentSummary(
              plan.picks,
              plan.docsAttachments,
              plan.profileLayers,
              applied !== undefined,
            ),
            // A finalized removal already says "1 project registration removed".
            ...(removal === undefined || removal.finalizedProject
              ? []
              : ["project kept until its cleanup settles"]),
          ],
          "The project holds no links, picks or docs attachments.",
          style,
        ),
        removalScopeBlock(plan.removal.scope, undefined, style),
        ...cleanupBlocks(plan.removal, removal, style, details),
        ...intentBlocks(plan.picks, plan.docsAttachments, plan.profileLayers, style),
        application === undefined
          ? []
          : labelLines("Fixed profile application", `${application.profileName}, dropped`, style),
        applied === undefined ? finalizeLines(plan.removal, style) : [],
        keptHookEntryLines(
          plan.hookEntriesKept?.filter(({ sharedFile }) => sharedFile === undefined),
          `They stay until project ${plan.project} is registered again, ${untilCleanAll}, or until you remove them by hand.`,
          style,
        ),
        // No project's sync changes the user's own hook file, so registering it again is no way out.
        keptHookEntryLines(
          plan.hookEntriesKept?.filter(({ sharedFile }) => sharedFile !== undefined),
          `They stay until \`${syncUser}\` or \`${syncEverywhere}\` takes them out, except those of a hook you also picked for yourself.`,
          style,
        ),
      ],
      hints: uniqueHints(
        removal === undefined
          ? [
              commandLine("project-remove", plan.project, "--apply"),
              ...blockedStatusHints([plan.removal]),
            ]
          : removal.finalizedProject
            ? []
            : [commandLine("project-remove", plan.project, "--apply")],
      ),
    });
  },
);

// docs reconcile

/** The project a docs report is about, when its actions name exactly one. */
const docsProject = (actions: ReadonlyArray<MountAction>) => {
  const names = [...new Set(actions.map((action) => action.evidence.projectName))];
  return names.length === 1 ? names[0] : undefined;
};

const docsIssueLines = (
  issues: ReadonlyArray<{ readonly code: string; readonly message: string }>,
  style: Style,
): ReadonlyArray<string> =>
  issues.length === 0
    ? []
    : [
        style.bold("Issues"),
        ...issues.flatMap((issue) => [
          ...flow([cell("!", style.yellow), cell(issue.code)], {
            width: style.width,
            indent: 2,
            hang: 4,
          }),
          ...paragraph(issue.message, { width: style.width, indent: 6, paint: style.dim }),
        ]),
      ];

/** Summary phrases of a docs application, set against the actions its plan chose. */
const docsAppliedSummary = (applied: ReadonlyArray<MountOutcome>): ReadonlyArray<string> => {
  const count = (select: (item: MountOutcome) => boolean) => applied.filter(select).length;
  const created = count(
    (outcome) => outcome._tag === "applied" && outcome.action.action === "create",
  );
  const removed = count(
    (outcome) => outcome._tag === "applied" && outcome.action.action === "remove",
  );
  const kept = count((outcome) => outcome._tag === "applied" && outcome.action.action === "keep");
  const failed = count((outcome) => outcome._tag === "failed");
  const blocked = count((outcome) => outcome._tag === "blocked");
  const unattempted = count((outcome) => outcome._tag === "skipped");
  const phrase = (value: number, text: string) =>
    value === 0 ? [] : [`${plural(value, "docs link")} ${text}`];
  return [
    ...phrase(created, "created"),
    ...phrase(removed, "removed"),
    ...phrase(kept, "unchanged"),
    ...phrase(failed, "failed"),
    ...phrase(blocked, "skipped (conflict)"),
    ...phrase(unattempted, "not attempted"),
  ];
};

/** One project's docs part of a sync, ready to place in the sync frame. */
export type DocsSyncPart = {
  /** The project the part's actions name, when they name exactly one. */
  readonly project: string | undefined;
  /** True when the part has no action and no issue, so it has nothing of its own to show. */
  readonly empty: boolean;
  readonly body: ReadonlyArray<ReadonlyArray<string>>;
  readonly hints: ReadonlyArray<string>;
};

/**
 * The docs part of a sync for one project. `flags` are the narrowing flags of the request, repeated
 * on the apply and retry commands so that they cannot do more than the preview showed.
 */
export const docsSyncPart = (
  plan: MountPlan,
  applied: MountApplication | undefined,
  flags: ReadonlyArray<string>,
  style: Style,
): DocsSyncPart => {
  const project = docsProject(plan.actions);
  const rows = docsRows(plan.actions, applied?.actions, style);
  const issues = (applied ?? plan).issues;
  const hasConflict = (applied?.actions ?? []).some(
    (outcome) => outcome._tag === "blocked" || outcome._tag === "failed",
  );
  const unattempted = (applied?.actions ?? []).some((outcome) => outcome._tag === "skipped");
  return {
    project,
    empty: plan.actions.length === 0 && issues.length === 0,
    body: [
      statementLines(
        applied !== undefined,
        applied === undefined ? docsSummary(plan, false) : docsAppliedSummary(applied.actions),
        "There are no docs links to reconcile.",
        style,
      ),
      rows.length === 0 ? [] : [style.bold("Docs links"), ...rows],
      docsIssueLines(issues, style),
    ],
    hints:
      project === undefined
        ? []
        : applied === undefined
          ? mountChanges(plan.actions) > 0
            ? [commandLine("sync", "--project", project, ...flags, "--apply")]
            : []
          : hasConflict || unattempted
            ? [commandLine("sync", "--project", project, ...flags)]
            : [],
  };
};

// project refresh

const changeCount = (project: ProjectRefreshProject) =>
  project.additions.length + project.reactivations.length + project.removals.length;

const removalDetail = (removal: ProjectRefreshProject["removals"][number]) =>
  [
    ...(removal.finalProject ? ["final root of the project"] : []),
    ...(removal.hasManagedEvidence ? ["has managed links"] : []),
    ...(removal.rootReachable ? [] : ["root unreachable"]),
  ].join(" · ");

const refreshPreviewRows = (project: ProjectRefreshProject, style: Style) => {
  const row = (lead: string, paint: Paint, path: string, detail = ""): Row => ({
    cells: [cell(lead, paint), cell(style.path(path)), cell(detail, style.dim)],
    notes: [],
    paintNotes: style.dim,
  });
  return rowLines(
    [
      ...project.additions.map((path) => row("+ add", style.green, path)),
      ...project.reactivations.map((path) => row("+ reactivate", style.green, path)),
      ...project.removals.map((removal) =>
        row(`− ${removal.action}`, style.red, removal.canonicalRoot, removalDetail(removal)),
      ),
    ],
    style,
  );
};

const changeVerb = (change: ProjectRefreshChange) =>
  change.action === "added"
    ? "add"
    : change.action === "reactivated"
      ? "reactivate"
      : change.action === "deregistered"
        ? "deregister"
        : "handoff";

const refreshChangeRows = (changes: ReadonlyArray<ProjectRefreshChange>, style: Style) =>
  rowLines(
    changes.map((change): Row => ({
      cells: [
        cell("✓ applied", style.green),
        cell(changeVerb(change)),
        cell(style.path(change.canonicalRoot)),
      ],
      notes: [],
      paintNotes: style.dim,
    })),
    style,
  );

/** One project's block: its heading with the number of root changes, then their rows. */
const projectBlock = (
  name: string,
  count: number,
  rows: ReadonlyArray<string>,
  style: Style,
): ReadonlyArray<string> => [
  ...headingLines(
    `Project ${name}`,
    count === 0 ? "no root changes" : plural(count, "root change"),
    style,
  ),
  ...rows,
];

/**
 * One block per project: the root changes a preview plans, or those an application made, which
 * can name a project the plan did not.
 */
const projectBlocks = (
  { plan, applied }: Slots<"project-refresh">,
  style: Style,
): ReadonlyArray<ReadonlyArray<string>> => {
  if (applied === undefined)
    return plan.refresh.projects.map((project) =>
      projectBlock(
        project.expectedProject.name,
        changeCount(project),
        refreshPreviewRows(project, style),
        style,
      ),
    );
  const names = [
    ...new Set([
      ...plan.refresh.projects.map((project) => project.expectedProject.name),
      ...applied.refresh.changes.map((change) => change.projectName),
    ]),
  ];
  return names.map((name) => {
    const changes = applied.refresh.changes.filter((change) => change.projectName === name);
    return projectBlock(name, changes.length, refreshChangeRows(changes, style), style);
  });
};

const refreshCleanupBlocks = (
  { plan, applied }: Slots<"project-refresh">,
  style: Style,
  details: boolean,
): ReadonlyArray<ReadonlyArray<string>> =>
  plan.removals.flatMap((removal, index) => {
    const result = applied?.removals[index];
    return [
      [
        ...removalScopeBlock(removal.scope, undefined, style, "Cleanup targets"),
        ...(applied !== undefined && result === undefined
          ? paragraph("No result was recorded for this cleanup; it was not applied.", {
              width: style.width,
              indent: 2,
              paint: style.yellow,
            })
          : []),
      ],
      ...cleanupBlocks(removal, result, style, details),
    ];
  });

/** A root refresh added or brought back has no links yet: sync the projects that gained one. */
const linkNewRootHints = (changes: ReadonlyArray<ProjectRefreshChange>) =>
  [
    ...new Set(
      changes.flatMap((change) =>
        change.action === "added" || change.action === "reactivated" ? [change.projectName] : [],
      ),
    ),
  ].flatMap((name) => [
    commandLine("sync", "--project", name),
    commandLine("sync", "--project", name, "--apply"),
  ]);

/** `tack project refresh`: the roots and links planned or changed. */
export const projectRefreshView = removalView<"project-refresh">(
  ({ plan, applied }, envelope, style, details) => {
    const rootChanges =
      applied === undefined
        ? plan.refresh.projects.reduce((total, project) => total + changeCount(project), 0)
        : applied.refresh.changes.length;
    const summary = [
      ...(rootChanges === 0 ? [] : [plural(rootChanges, "root change")]),
      ...readerCachesSummary(plan, applied),
      ...plan.removals.flatMap((removal, index) =>
        cleanupSummary(removal, applied?.removals[index]),
      ),
      ...(applied === undefined
        ? docsSummary({ actions: plan.mounts.flatMap((mounts) => mounts.actions) }, false)
        : docsAppliedSummary(applied.mounts.flatMap((mounts) => mounts.actions))),
      ...(applied !== undefined && applied.refresh.removedProjects.length > 0
        ? [
            `${plural(applied.refresh.removedProjects.length, "project")} removed (${applied.refresh.removedProjects.join(", ")})`,
          ]
        : []),
    ];
    const docsBlock = docsRows(
      plan.mounts.flatMap((mounts) => mounts.actions),
      applied?.mounts.flatMap((mounts) => mounts.actions),
      style,
    );
    const scopeArgs =
      plan.selection.selector._tag !== "bare"
        ? selectorFlags(plan.selection.selector)
        : plan.selection.cwd === undefined
          ? []
          : ["--cwd", plan.selection.cwd];
    const hasChanges =
      plan.refresh.projects.some((project) => changeCount(project) > 0) ||
      plan.removals.some(removalHasChanges) ||
      mountChanges(plan.mounts.flatMap((mounts) => mounts.actions)) > 0;
    return frameView(envelope, style, {
      scope:
        plan.refresh.scope._tag === "project"
          ? `project ${plan.refresh.scope.projectName}`
          : "all projects",
      body: [
        statementLines(applied !== undefined, summary, "Everything is up to date.", style),
        ...projectBlocks({ plan, applied }, style),
        handMadeLines(plan.handMade, style),
        readerCachesSection(plan, applied, style),
        ...refreshCleanupBlocks({ plan, applied }, style, details),
        docsBlock.length === 0 ? [] : [style.bold("Docs links"), ...docsBlock],
        docsIssueLines(
          (applied ?? plan).mounts.flatMap((mounts) => mounts.issues),
          style,
        ),
      ],
      hints: uniqueHints(
        applied === undefined
          ? [
              ...(hasChanges ? [commandLine("project-refresh", ...scopeArgs, "--apply")] : []),
              ...blockedStatusHints(plan.removals),
            ]
          : [
              ...retryHints(applied.removals, applied.refresh.removedProjects),
              ...plan.removals.flatMap((removal, index) =>
                leftEntryHints(removal, applied.removals[index]),
              ),
              ...[
                ...new Set(
                  applied.mounts
                    .flatMap((mounts) => mounts.actions)
                    .flatMap((action) =>
                      action._tag !== "applied" ? [action.action.evidence.projectName] : [],
                    ),
                ),
              ].map((name) => commandLine("sync", "--no-adapters", "--project", name)),
              ...linkNewRootHints(applied.refresh.changes),
            ],
      ),
    });
  },
);

/** `tack state clean`, with or without `--pending`: the cleanup planned or done. */
export const stateCleanView = selectedRemovalView("state-clean");

/** `tack state reset`: the cleanup planned or done, and whether the state went. */
export const stateResetView = selectedRemovalView("state-reset");
