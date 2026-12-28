import {
  type OutcomeBuilders,
  type OutcomeNotes,
  type PayloadSchemas,
  compareCodeUnits,
  selectorFlags,
} from "@tackup/definitions";
import { Schema, SchemaAST } from "effect";
import { layerOverrides, type LayerOverride } from "../../domain/choices/selection.ts";
import { statusPayload, type StatusReport } from "../../domain/status/status-schema.ts";
import {
  MountApplicationSchema,
  MountPlanSchema,
  type MountApplication,
  type MountPlan,
} from "../../domain/links/mount-schema.ts";
import { ReconciliationApplyResultSchema } from "../../domain/reconciliation/reconciliation-application-schema.ts";
import { ReconciliationCommandPlanSchema } from "../../domain/reconciliation/reconciliation-schema.ts";
import {
  SyncApplicationSchema,
  SyncPlanSchema,
  type SyncOptions,
} from "../../domain/reconciliation/sync-schema.ts";
import { statusPartialCauses } from "../../features/status/status.ts";
import {
  projectInspectionCauses,
  reconciliationApplicationCauses,
  removalCauses,
  sourceCauses,
} from "../../features/reconciliation/partial-cause.ts";
import type { SyncApplication, SyncPlan } from "../../features/reconciliation/sync-command.ts";
import type {
  SettingsEntryConflict,
  SettingsFileApplication,
  SettingsFilePlan,
} from "../../domain/settings-entries/plan-schema.ts";
import {
  placedHandlerText,
  type PlacedHandler,
} from "../../domain/settings-entries/settings-document.ts";
import { andList } from "../../domain/word-lists.ts";
import { actionResource, unreadableConflictOf } from "../../domain/settings-entries/planning.ts";
import type { ProfileApplyExecution } from "../../features/profiles/profile-apply.ts";
import type { BundleApplyResult } from "../../features/profiles/bundle-apply.ts";
import {
  bundleRevisionCommands,
  type BundleRevisionOutcome,
} from "../../domain/state/bundle-revision-schema.ts";
import type { ProjectInspection, SelectionEcho } from "../../features/projects/project.ts";
import type { CheckoutObservation } from "../../features/projects/checkout.ts";
import type { State } from "../../domain/state/state-schema.ts";
import { sourceLoadsNothing, type SourceListEntry } from "../../features/imports/import-display.ts";
import type { RemovalPlan, RemovalResult } from "../../domain/reconciliation/removal-schema.ts";
import type { DoctorReport } from "../../domain/doctor/doctor-schema.ts";
import type { SetupWarning } from "../../domain/hints/setup-warnings.ts";
import type { ChoiceAddressCandidates, SetChoiceResult } from "../../features/choices/choice.ts";
import type { SelectableAddress } from "../../domain/sources/catalog-schema.ts";
import { commandDeclarations, type PayloadSlot, payloadSlots } from "../commands/declarations.ts";
import { extensionNeedText, type ExtensionNeed } from "../../domain/extensions/extension-need.ts";
import { partialCauseDiagnostic } from "./partial-causes.ts";
import { commandLine } from "./command-line.ts";
import type { pickInclude } from "../commands/pick.ts";
import type { profileList } from "../commands/profiles.ts";
import type { projectList } from "../commands/projects.ts";
import type { sourceList } from "../commands/sources.ts";
import type { PublicDiagnosticSchema, PublicOutcome } from "./public-outcome.ts";

type Diagnostic = typeof PublicDiagnosticSchema.Type;

/** Validates a domain value as the JSON placed in a public payload slot. */
export const toJson = Schema.decodeUnknownSync(Schema.Json);

/** A successful read-only observation. */
export const resultOutcome = (result: unknown): PublicOutcome => ({
  classification: "success",
  diagnostics: [],
  result: toJson(result),
});

/** The `kind` literal that leads a payload schema, or `undefined` for a schema without one. */
const kindOf = (schema: PayloadSchemas[PayloadSlot]): string | undefined => {
  const kind =
    schema !== undefined && "fields" in schema ? Object(schema.fields)["kind"] : undefined;
  return Schema.isSchema(kind) && SchemaAST.isLiteral(kind.ast)
    ? String(kind.ast.literal)
    : undefined;
};

/**
 * The outcome of the slots a run reports: each slot led by its schema's `kind`, when it has one. A
 * failure classifies the outcome and leads its diagnostics; otherwise a warning makes it partial,
 * unless the notes say it does not.
 */
const reportOutcome = (
  payloads: PayloadSchemas,
  slots: { readonly [Slot in PayloadSlot]?: object },
  notes: OutcomeNotes = {},
): PublicOutcome => {
  const warnings = notes.warnings ?? [];
  const { failure } = notes;
  return {
    classification:
      failure?.classification ??
      (warnings.length === 0 || notes.partial === false ? "success" : "partial"),
    diagnostics: [
      ...(failure === undefined ? [] : [{ ...failure, severity: "error" as const }]),
      ...warnings.map((warning) => ({ ...warning, severity: "warning" as const })),
    ],
    ...Object.fromEntries(
      payloadSlots.flatMap((slot) => {
        const fields = slots[slot];
        const kind = kindOf(payloads[slot]);
        return fields === undefined
          ? []
          : [[slot, toJson(kind === undefined ? fields : { kind, ...fields })]];
      }),
    ),
  };
};

/**
 * The outcome builders of a built command: one per slot its spec declares, which fills that slot
 * with the fields it is given, led by the schema's `kind`, and `report` for several slots at once.
 */
export const outcomeBuildersOf = <P extends PayloadSchemas>(
  payloads: P,
): OutcomeBuilders<P, PublicOutcome> =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- One builder per declared slot, and `report`, which is what `OutcomeBuilders` lists.
  Object.fromEntries([
    ...payloadSlots.flatMap((slot) =>
      payloads[slot] === undefined
        ? []
        : [
            [
              slot,
              (fields: object, notes?: OutcomeNotes) =>
                reportOutcome(payloads, { [slot]: fields }, notes),
            ],
          ],
    ),
    [
      "report",
      (slots: { readonly [Slot in PayloadSlot]?: object }, notes?: OutcomeNotes) =>
        reportOutcome(payloads, slots, notes),
    ],
  ]) as OutcomeBuilders<P, PublicOutcome>;

/**
 * Presents persisted choices, one change per resource. A choice whose address the catalog lacks
 * is still kept, since a source can provide it later, but it is not accepted silently: a warning
 * names the address and the catalog addresses the operator probably meant.
 *
 * @param candidatesOf - The catalog addresses closest to an address, or `undefined` when the
 *   catalog has it.
 */
export const choiceSetOutcome = (
  outcome: Pick<OutcomeBuilders<typeof pickInclude.payloads, PublicOutcome>, "applied">,
  changes: ReadonlyArray<SetChoiceResult>,
  candidatesOf: (address: SelectableAddress) => ReadonlyArray<SelectableAddress> | undefined,
): PublicOutcome =>
  outcome.applied(
    { changes },
    {
      // Each choice is kept, so the run succeeds with the warnings.
      partial: false,
      warnings: changes.flatMap(({ choice }) => {
        const candidates = candidatesOf(choice.address);
        return candidates === undefined
          ? []
          : [
              {
                code: "choice-address-not-in-catalog",
                details: toJson({
                  candidates,
                  subject: { address: choice.address },
                } satisfies ChoiceAddressCandidates),
                message: "The chosen address is not in the current catalog; check it for a typo.",
              },
            ];
      }),
    },
  );

/** Reports `partial` with the given warnings when any are present, and success otherwise. */
const partialWhen = (
  warnings: ReadonlyArray<Omit<Diagnostic, "severity">>,
): Pick<PublicOutcome, "classification" | "diagnostics"> => ({
  classification: warnings.length > 0 ? "partial" : "success",
  diagnostics: warnings.map((warning) => ({ ...warning, severity: "warning" })),
});

/** A preview, or a preview plus its application when one ran. */
const planOutcome = (
  execution: { readonly plan: unknown; readonly applied?: unknown },
  warnings: ReadonlyArray<Omit<Diagnostic, "severity">>,
): PublicOutcome => ({
  ...(execution.applied === undefined ? {} : { applied: toJson(execution.applied) }),
  ...partialWhen(warnings),
  plan: toJson(execution.plan),
});

/** One warning per bundle revision whose payload an application could not remove. */
const bundleRevisionWarnings = (
  outcomes: ReadonlyArray<BundleRevisionOutcome> | undefined,
): ReadonlyArray<Omit<Diagnostic, "severity">> =>
  (outcomes ?? []).flatMap((outcome) =>
    outcome._tag === "failed"
      ? [
          {
            code: "bundle-revision-left",
            message: `Tack could not remove the bundle revision at ${outcome.path}: ${outcome.message}. It stays registered, and the next ${bundleRevisionCommands} tries again.`,
            details: { identity: outcome.identity, path: outcome.path },
          },
        ]
      : [],
  );

/**
 * Presents a preview/apply workflow whose removal work can retain obligations: each blocked action
 * of a preview, or each action an application did not apply, is a partial cause naming its
 * destination, and so are the hook entries it leaves in a settings file and the bundle revisions it
 * could not remove. `causes` adds the workflow's other partial causes.
 */
export const removalOutcome = (
  execution: { readonly plan: unknown; readonly applied?: unknown },
  removals: {
    readonly planned: ReadonlyArray<Pick<RemovalPlan, "actions" | "scope" | "settingsEntries">>;
    readonly applied:
      | ReadonlyArray<Pick<RemovalResult, "actions" | "bundleRevisions" | "settingsEntries">>
      | undefined;
  },
  causes: ReadonlyArray<Omit<Diagnostic, "severity">> = [],
): PublicOutcome =>
  planOutcome(execution, [
    ...removalCauses(removals.planned, removals.applied).map(partialCauseDiagnostic),
    ...removals.planned.flatMap((plan, index) =>
      removalEntryWarnings(plan, removals.applied?.[index]?.settingsEntries),
    ),
    ...(removals.applied ?? []).flatMap((applied) =>
      bundleRevisionWarnings(applied.bundleRevisions),
    ),
    ...causes,
  ]);

const strict = { onExcessProperty: "error" } as const;
const validCommandPlan = Schema.decodeUnknownSync(ReconciliationCommandPlanSchema, strict);
const validApplyResult = Schema.decodeUnknownSync(ReconciliationApplyResultSchema, strict);
const validMountPlan = Schema.decodeUnknownSync(MountPlanSchema, strict);
const validMountApplication = Schema.decodeUnknownSync(MountApplicationSchema, strict);

/**
 * The warnings of one project's docs mounts. They come from the applied result when there is one,
 * since application can meet new conflicts.
 */
const docsWarnings = (
  plan: MountPlan,
  applied: MountApplication | undefined,
): ReadonlyArray<Omit<Diagnostic, "severity">> => {
  const report = applied ?? plan;
  const subject = (action: MountPlan["actions"][number]) =>
    toJson({
      subject: {
        resource: action.evidence.resource,
        destinationPath: action.evidence.destinationPath,
      },
    });
  return [
    ...report.issues.map((issue) => ({
      code: issue.code,
      message: issue.message,
      details: toJson({ subject: issue.subject }),
    })),
    ...(applied === undefined
      ? plan.actions.flatMap((action) =>
          action.action === "conflict"
            ? [{ code: action.code, message: action.message, details: subject(action) }]
            : [],
        )
      : applied.actions.flatMap((outcome) =>
          outcome._tag === "applied"
            ? []
            : [
                {
                  code: outcome._tag === "skipped" ? outcome.reason : outcome.code,
                  message:
                    outcome._tag === "skipped"
                      ? "The docs action was not attempted while recovery is pending."
                      : outcome.message,
                  details: subject(outcome.action),
                },
              ],
        )),
  ];
};

/** The mounts of the synced projects whose removal is owed, as both payloads carry them. */
const pendingField = (plan: SyncPlan) =>
  plan.pendingRemovals.length === 0 ? {} : { pendingRemovals: plan.pendingRemovals };

/** What applying a sync did to harness links, mounts and hook entries, as its payload publishes it. */
const applicationOf = (applied: SyncApplication) => ({
  resources: applied.resources === undefined ? null : validApplyResult(applied.resources),
  mounts: applied.mounts.map((mounts) => validMountApplication(mounts)),
  ...(applied.settingsEntries.length === 0 ? {} : { settingsEntries: applied.settingsEntries }),
});

/** Why Tack leaves a settings file as it is, as a clause after its path and a colon. */
const settingsIssueWords = {
  "cannot-read": "it cannot be read",
  "not-json": "it is not valid JSON",
  "not-an-object": "it does not hold a JSON object",
  "hooks-not-an-object": "its hooks key is not an object",
  "event-not-a-list": "an event under its hooks key is not a list",
  "cannot-write": "it cannot be written",
} as const satisfies Record<SettingsFileIssue, string>;

type SettingsFileIssue = Extract<SettingsFileApplication, { _tag: "failed" }>["issue"];

/** The flags of a sync's targets and source, which a command that repeats it names again. */
const syncFlagsOf = (plan: SyncPlan) => [
  ...(plan.resources === undefined ? [] : selectorFlags(plan.resources.selection.selector)),
  ...(plan.resources?.sourceRegistrationId === undefined
    ? []
    : ["--source", plan.resources.sourceRegistrationId]),
];

/** The command that runs a sync of the targets and source of `syncFlags` again with `--force`. */
const forceCommand = (syncFlags: ReadonlyArray<string>) =>
  commandLine("sync", ...syncFlags, "--force", "--apply");

/** Placed handlers as one phrase, such as `` `lint` under Stop and `fmt` under PostToolUse `Edit` ``. */
const handlersText = (handlers: ReadonlyArray<PlacedHandler>) =>
  andList(handlers.map(placedHandlerText));

/** The words that agree with how many handlers a sentence names. */
const handlerWords = (handlers: ReadonlyArray<PlacedHandler>) =>
  handlers.length === 1
    ? { noun: "handler", verb: "is", pronoun: "it" }
    : { noun: "handlers", verb: "are", pronoun: "them" };

/**
 * What a conflict over settings entries tells the operator, with the command that resolves it: a
 * sync of the targets and source of `syncFlags`.
 */
const entryConflictMessage = (
  syncFlags: ReadonlyArray<string>,
  file: SettingsFilePlan,
  conflict: SettingsEntryConflict,
) => {
  switch (conflict._tag) {
    case "settings-entry-drift": {
      const { noun, verb, pronoun } = handlerWords(conflict.missing);
      return `The hook ${conflict.record.resource.name} in ${file.settingsPath} was changed outside Tack: its ${noun} ${handlersText(conflict.missing)} ${verb} no longer as Tack wrote ${pronoun}, so Tack keeps the file as it is. Run \`${forceCommand(syncFlags)}\` to write the hook's entries again: it replaces a changed handler that still runs Tack's command, and writes the hook's beside any other; its preview names each.`;
    }
    case "settings-entry-foreign":
      return `${file.settingsPath} already holds an entry of the hook ${conflict.resource.name} that Tack has no record of, so Tack leaves it to whoever wrote it. When it is exactly the hook's, \`${forceCommand(syncFlags)}\` records it as Tack's.`;
    case "settings-file-unreadable":
      return `Tack writes no hook into ${file.settingsPath}: ${settingsIssueWords[conflict.issue]}. Fix the file, then sync again.`;
    // Coverage skip: the exhaustive never guard cannot run for a well-typed conflict.
    /* v8 ignore next -- @preserve */
    default: {
      const exhaustive: never = conflict;
      return exhaustive;
    }
  }
};

/** What a conflict is about, as flat text: its file, and its hook and changed handlers when it has them. */
const entryConflictDetails = (file: SettingsFilePlan, conflict: SettingsEntryConflict) => {
  switch (conflict._tag) {
    case "settings-entry-drift":
      return {
        settingsPath: file.settingsPath,
        hook: conflict.record.resource.name,
        handlers: handlersText(conflict.missing),
      };
    case "settings-entry-foreign":
      return { settingsPath: file.settingsPath, hook: conflict.resource.name };
    case "settings-file-unreadable":
      return { settingsPath: file.settingsPath, issue: conflict.issue };
    // Coverage skip: the exhaustive never guard cannot run for a well-typed conflict.
    /* v8 ignore next -- @preserve */
    default: {
      const exhaustive: never = conflict;
      return exhaustive;
    }
  }
};

/** The command that retries the removals owed on one target. */
const pendingCleanCommand = (target: SettingsFilePlan["target"]) =>
  commandLine("state-clean", "--pending", ...selectorFlags(target), "--apply");

/** The diagnostic code of a settings file that Tack left as it is. */
const settingsIssueCode = (issue: SettingsFileIssue) =>
  issue === "cannot-write" ? "settings-file-unwritable" : "settings-file-unreadable";

/**
 * One warning per hook whose record a plan forgets while an edited copy of its handlers stays in the
 * file, running. `lead` says why Tack lets the hook go.
 */
const entryLeftWarnings = (
  files: ReadonlyArray<SettingsFilePlan>,
  lead: (hook: string) => string,
) =>
  files.flatMap((file) =>
    file.actions.flatMap((action) =>
      (action._tag === "entry-retire" || action._tag === "entry-remove") && action.left.length > 0
        ? [
            {
              code: "settings-entry-left",
              message: `${lead(action.record.resource.name)}, but ${file.settingsPath} holds a changed copy of its ${handlerWords(action.left).noun} ${handlersText(action.left)}, which Tack no longer counts as its own: it keeps running. Remove it from the file by hand if you do not want it.`,
              details: {
                settingsPath: file.settingsPath,
                hook: action.record.resource.name,
                handlers: handlersText(action.left),
              },
            },
          ]
        : [],
    ),
  );

/**
 * The warnings of the hook entries a removal takes out of their settings files: one per edited copy
 * it leaves, and one per file it cannot change, which names the hooks whose entries and records
 * stay and the command that tries again: a root that left its project is retried as pending.
 */
const removalEntryWarnings = (
  plan: Pick<RemovalPlan, "scope" | "settingsEntries">,
  applied: ReadonlyArray<SettingsFileApplication> | undefined,
): ReadonlyArray<Omit<Diagnostic, "severity">> => {
  const files = plan.settingsEntries ?? [];
  const unchanged = files.flatMap((file) => {
    const failed = (applied ?? []).flatMap((each) =>
      each._tag === "failed" && each.settingsPath === file.settingsPath
        ? [
            {
              issue: each.issue,
              hooks: file.actions.map((action) => actionResource(action).name),
            },
          ]
        : [],
    );
    const unreadable = unreadableConflictOf(file);
    const retry =
      plan.scope._tag === "retry-targets" || plan.scope._tag === "maintenance"
        ? `run \`${pendingCleanCommand(file.target)}\``
        : "run this command again";
    return [...(unreadable === undefined ? [] : [unreadable]), ...failed].map(
      ({ issue, hooks }) => ({
        retry,
        details: { settingsPath: file.settingsPath, issue, hooks: andList(hooks) },
      }),
    );
  });
  return [
    ...entryLeftWarnings(files, (hook) => `Tack forgets the hook ${hook}`),
    ...unchanged.map(({ details, retry }) => ({
      code: settingsIssueCode(details.issue),
      message: `Tack cannot take the hook entries of ${details.hooks} out of ${details.settingsPath}: ${settingsIssueWords[details.issue]}. They stay there. Fix the file, then ${retry}.`,
      details,
    })),
  ];
};

/**
 * The warnings of settings entries planned for a sync of the targets and source of `syncFlags`:
 * one per conflict a plan meets, one per hook whose record it forgets while an edited copy of its
 * handlers keeps running, and one per file left unwritten.
 */
const settingsEntryWarnings = (
  files: ReadonlyArray<SettingsFilePlan>,
  syncFlags: ReadonlyArray<string>,
  applied: ReadonlyArray<SettingsFileApplication> | undefined,
) => [
  ...files.flatMap((file) =>
    file.conflicts.map((conflict) => ({
      code: conflict._tag,
      message: entryConflictMessage(syncFlags, file, conflict),
      details: entryConflictDetails(file, conflict),
    })),
  ),
  ...entryLeftWarnings(files, (hook) => `The hook ${hook} is no longer selected`),
  ...(applied ?? []).flatMap((file) =>
    file._tag === "applied"
      ? []
      : [
          {
            code: settingsIssueCode(file.issue),
            message: `Tack wrote nothing to ${file.settingsPath}: ${settingsIssueWords[file.issue]}.`,
            details: { settingsPath: file.settingsPath, issue: file.issue },
          },
        ],
  ),
];

/** The warnings of a sync's settings entries, with the commands that repeat its targets and source. */
const entryWarnings = (
  sync: SyncPlan,
  applied: ReadonlyArray<SettingsFileApplication> | undefined,
) => settingsEntryWarnings(sync.settingsEntries, syncFlagsOf(sync), applied);

/**
 * What `status` reports of the settings entries a sync of its targets would plan: the warnings a
 * sync gives, and one `settings-entry-pending` per file with entries to write, rewrite, adopt,
 * remove or forget, as a link a sync would create is pending work. Entries whose root left its
 * project are an owed removal, one `settings-entry-owed` per file.
 */
const statusEntryWarnings = (report: StatusReport) => {
  const syncFlags = selectorFlags(report.selection.selector);
  const files = report.settingsEntries ?? [];
  return [
    ...settingsEntryWarnings(files, syncFlags, undefined),
    ...files.flatMap((file) => {
      const hooks = andList([
        ...new Set(file.actions.map((action) => actionResource(action).name)),
      ]);
      return file.actions.length === 0
        ? []
        : [
            {
              code: "settings-entry-pending",
              message: `The hook entries of ${hooks} in ${file.settingsPath} are not as selected yet. \`${commandLine("sync", ...syncFlags, "--apply")}\` writes or removes them.`,
              details: { settingsPath: file.settingsPath, hooks },
            },
          ];
    }),
    ...(report.unsyncedHookEntries ?? []).flatMap(
      ({ settingsPath, target, hooks, reason, issue }) =>
        reason === "root-handed-off"
          ? [
              {
                code: "settings-entry-owed",
                message: `${target.canonicalPath} left its project, but Tack has not taken the hook entries of ${andList(hooks)} out of ${settingsPath} yet. ${issue === undefined ? "Run" : `Tack cannot use the file: ${settingsIssueWords[issue]}. Fix it, then run`} \`${pendingCleanCommand(target)}\`.`,
                details: { settingsPath, hooks: andList(hooks) },
              },
            ]
          : [],
    ),
  ];
};

/**
 * The warnings of a sync preview or application: one per harness-link cause, docs issue or conflict,
 * and owed docs removal. `source add` reports the same warnings for the delivery of its source.
 */
export const syncWarnings = ({
  plan,
  applied,
}: {
  readonly plan: SyncPlan;
  readonly applied?: SyncApplication;
}) => {
  const mounts = applied === undefined ? undefined : applicationOf(applied).mounts;
  return [
    ...[
      ...(plan.resources?.causes ?? plan.layerCauses ?? []),
      ...(applied?.resources === undefined
        ? []
        : reconciliationApplicationCauses(applied.resources)),
    ].map(partialCauseDiagnostic),
    ...plan.mounts.flatMap((entry, index) => docsWarnings(validMountPlan(entry), mounts?.[index])),
    ...plan.pendingRemovals.map((pending) =>
      partialCauseDiagnostic({
        code: "pending-removal",
        subject: { cause: pending.cause, destinationPath: pending.destinationPath },
      }),
    ),
    ...entryWarnings(plan, applied?.settingsEntries),
  ];
};

/**
 * The public payload of a sync preview: the harness-link part with the selection it was planned for,
 * one mount plan per owner and project, and the owed mount removals.
 */
export const syncPlanPayload = (plan: SyncPlan, options: SyncOptions | undefined) =>
  ({
    kind: SyncPlanSchema.fields.kind.literal,
    resources:
      plan.resources === undefined
        ? null
        : validCommandPlan({ ...plan.resources.plan, selection: plan.resources.selection }),
    mounts: plan.mounts.map((mounts) => validMountPlan(mounts)),
    ...pendingField(plan),
    ...(plan.generatedSkills.length === 0 ? {} : { generatedSkills: plan.generatedSkills }),
    ...(plan.settingsEntries.length === 0 ? {} : { settingsEntries: plan.settingsEntries }),
    ...(options === undefined ? {} : { options }),
  }) satisfies typeof SyncPlanSchema.Type;

/** The public payload of what applying a sync plan did, with the mount removals still owed. */
export const syncApplicationPayload = (plan: SyncPlan, applied: SyncApplication) =>
  ({
    kind: SyncApplicationSchema.fields.kind.literal,
    ...applicationOf(applied),
    ...pendingField(plan),
  }) satisfies typeof SyncApplicationSchema.Type;

/** Adds one quiet note per layer member that an exclude keeps out; it changes no classification. */
const withLayerOverrides = (
  outcome: PublicOutcome,
  overrides: ReadonlyArray<LayerOverride>,
): PublicOutcome => ({
  ...outcome,
  diagnostics: [
    ...outcome.diagnostics,
    ...overrides.map((subject) => ({
      code: "profile-layer-overridden",
      details: toJson({ subject }),
      message: "Your exclude keeps out a resource that an enabled profile names.",
      severity: "info" as const,
    })),
  ],
});

/**
 * Adds one `warning` diagnostic per setup warning, with its subject and the command that settles it
 * as `details`, and keeps the classification: a setup warning never makes a command partial.
 */
export const withSetupWarnings = (
  outcome: PublicOutcome,
  warnings: ReadonlyArray<SetupWarning>,
): PublicOutcome =>
  warnings.length === 0
    ? outcome
    : {
        ...outcome,
        diagnostics: [
          ...outcome.diagnostics,
          ...warnings.map(({ code, message, next, subject }) => ({
            code,
            details: toJson({ subject, next }),
            message,
            severity: "warning" as const,
          })),
        ],
      };

/**
 * Presents a sync preview or application, partial with one warning per `syncWarnings` cause, with
 * the setup warnings of its selection and one note per layer member an exclude keeps out.
 */
export const syncOutcome = (
  execution: { readonly plan: SyncPlan; readonly applied?: SyncApplication },
  options: SyncOptions | undefined,
): PublicOutcome =>
  withLayerOverrides(
    withSetupWarnings(
      {
        ...partialWhen(syncWarnings(execution)),
        plan: toJson(syncPlanPayload(execution.plan, options)),
        ...(execution.applied === undefined
          ? {}
          : { applied: toJson(syncApplicationPayload(execution.plan, execution.applied)) }),
      },
      execution.plan.resources?.warnings ?? [],
    ),
    execution.plan.resources?.overrides ?? [],
  );

/**
 * Presents a fixed profile application of `profile apply` or `bundle apply`. It is a domain
 * outcome when it refused before mutation. It is partial when its delivery is incomplete, its sync
 * plan meets a conflict, a blocked member or an incomplete docs mount, or applying left a harness
 * link or docs action unapplied or a bundle revision it could not remove.
 */
export const profileApplyOutcome = ({
  plan,
  applied,
}: ProfileApplyExecution | BundleApplyResult): PublicOutcome => {
  const incomplete =
    plan.delivery.incomplete ||
    plan.sync?.resources?.plan.units.some(
      (unit) => unit.summary.conflict + unit.summary.blocked > 0,
    ) === true ||
    plan.sync?.mounts.some((mounts) => mounts.complete === false) === true ||
    applied?.resources?.units.some((unit) =>
      unit.actions.some((action) => action._tag !== "applied"),
    ) === true ||
    applied?.mounts.some((mounts) => mounts.actions.some((action) => action._tag !== "applied")) ===
      true;
  // Settings entries and bundle revisions say what they leave undone as warnings.
  const warnings = [
    ...(plan.sync === undefined ? [] : entryWarnings(plan.sync, applied?.settingsEntries)),
    ...bundleRevisionWarnings(
      applied !== undefined && "bundleRevisions" in applied ? applied.bundleRevisions : undefined,
    ),
  ];
  return {
    classification: plan.refused
      ? "domain"
      : incomplete || warnings.length > 0
        ? "partial"
        : "success",
    diagnostics: warnings.map((warning) => ({ ...warning, severity: "warning" as const })),
    plan: toJson(plan),
    ...(applied === undefined ? {} : { applied: toJson(applied) }),
  };
};

/** The setup gap an empty project reports, with the step that closes it. */
const validCatalogReport = Schema.decodeUnknownSync(commandDeclarations.catalog.result, strict);

/**
 * Presents a catalog report, partial when it is incomplete. The summary diagnostic counts the
 * result's issues rather than repeating them. A report that breaks its contract, such as a resource
 * whose kind disagrees with its address, is a defect the host reports as an internal error.
 */
export const catalogOutcome = (candidate: unknown): PublicOutcome => {
  const report = validCatalogReport(candidate);
  return {
    ...partialWhen(
      report.complete === true
        ? []
        : [
            {
              code: "catalog-partial",
              details: { issues: report.issues.length },
              message: "Some candidates or sources have issues; see the result issues.",
            },
          ],
    ),
    result: toJson(report),
  };
};

/**
 * Presents source inspection, partial when health issues need attention, or when a source loads
 * nothing because every declaration has a problem. A label clash is an error, which
 * `withSourceErrors` adds.
 */
export const sourcesOutcome = (
  outcome: OutcomeBuilders<typeof sourceList.payloads, PublicOutcome>,
  sources: ReadonlyArray<SourceListEntry>,
): PublicOutcome =>
  outcome.result(
    { sources },
    {
      warnings: [
        ...sourceCauses(
          sources.flatMap((source) => (source.status === "unhealthy" ? [source] : [])),
        ).map(partialCauseDiagnostic),
        ...sources.flatMap((source) =>
          sourceLoadsNothing(source)
            ? [
                {
                  code: "source-loads-nothing",
                  details: { sourceRegistrationId: source.registration.id },
                  message: `${source.registration.canonicalPath} loads nothing: every declaration has a problem and finds no resource. tack source check on the source shows what to fix.`,
                },
              ]
            : [],
        ),
      ],
    },
  );

/** Presents the declared profiles, partial with one warning per broken declaration. */
export const profileListOutcome = (
  outcome: OutcomeBuilders<typeof profileList.payloads, PublicOutcome>,
  list: Omit<(typeof profileList.payloads.result)["Type"], "kind">,
): PublicOutcome =>
  outcome.result(list, {
    warnings: list.findings.map((finding) => ({
      code: finding.code,
      details: {
        file: finding.file,
        ...(finding.field === undefined ? {} : { field: finding.field }),
      },
      message: `${finding.message} ${finding.remedy}`,
    })),
  });

/**
 * Presents project inspection, partial with one warning per removing project, unhealthy anchor,
 * and missing, unhealthy or removing root, as `status` reports them.
 */
export const projectsOutcome = (
  outcome: OutcomeBuilders<typeof projectList.payloads, PublicOutcome>,
  projects: ReadonlyArray<ProjectInspection>,
): PublicOutcome =>
  outcome.result(
    { projects },
    { warnings: projects.flatMap(projectInspectionCauses).map(partialCauseDiagnostic) },
  );

/**
 * Presents status, partial with one warning per unhealthy, unresolved or unreconciled cause, and
 * per settings entry conflict or pending change, worded as a sync words them.
 */
export const statusOutcome = (report: StatusReport): PublicOutcome =>
  withLayerOverrides(
    {
      ...partialWhen([
        ...statusPartialCauses(report).map(partialCauseDiagnostic),
        ...statusEntryWarnings(report),
      ]),
      result: toJson(statusPayload(report)),
    },
    report.namespaces.flatMap(({ selection }) => layerOverrides(selection)),
  );

/**
 * Warns that the current directory is a worktree of a reported project that Tack has not added,
 * so status cannot vouch for it: that worktree has no links, whatever the registered roots show.
 */
export const withUnregisteredWorktree = (
  outcome: PublicOutcome,
  checkout: CheckoutObservation,
  scope: StatusReport["scope"],
): PublicOutcome =>
  checkout._tag !== "unregistered-worktree" ||
  scope._tag === "user" ||
  (scope._tag === "project" && scope.projectName !== checkout.projectName)
    ? outcome
    : {
        ...outcome,
        classification: outcome.classification === "success" ? "partial" : outcome.classification,
        diagnostics: [
          ...outcome.diagnostics,
          {
            code: "worktree-not-registered",
            details: { projectName: checkout.projectName, root: checkout.root },
            message: `This directory is in ${checkout.root}, a worktree of project ${checkout.projectName} that Tack has not registered yet, so it has no links.`,
            severity: "warning",
          },
        ],
        next: [["tack", "project", "refresh", "--apply"], ...(outcome.next ?? [])],
      };

/** Adds one quiet reminder about pending removals that a narrow selector cannot settle. */
export const withOutsidePendingDiagnostic = (
  outcome: PublicOutcome,
  state: State,
  selection: SelectionEcho,
): PublicOutcome => {
  if (selection.selector._tag === "all") return outcome;
  const projectName =
    selection.selector._tag === "bare"
      ? selection.containingRoot?.projectName
      : selection.selector._tag === "project"
        ? selection.selector.projectName
        : undefined;
  // Every owed removal counts, whether it is a harness link's or a docs mount's.
  const outside = state.data.links.filter((record) => {
    const target = record.target;
    return (
      record.removal !== undefined &&
      (projectName === undefined
        ? target._tag !== "user"
        : target._tag !== "project-root" || target.projectName !== projectName)
    );
  });
  if (outside.length === 0) return outcome;
  const owners = [
    ...new Set(
      outside.map((record) => (record.target._tag === "user" ? "user" : record.target.projectName)),
    ),
  ].sort(compareCodeUnits);
  return {
    ...outcome,
    diagnostics: [
      ...outcome.diagnostics,
      {
        code: "pending-removals-outside-scope",
        details: { count: outside.length, owners },
        message: `${outside.length} pending removal${outside.length === 1 ? "" : "s"} outside this scope (${owners.join(", ")}).`,
        severity: "info",
      },
    ],
  };
};

/**
 * Presents the health report. A warning or a skip is a normal finding and succeeds; any failed
 * check is a domain failure that still carries the complete report and one error per failed check.
 */
export const doctorOutcome = (candidate: DoctorReport): PublicOutcome => {
  const report = Schema.decodeUnknownSync(commandDeclarations.doctor.result, strict)(candidate);
  const failed = report.checks.filter((check) => check.outcome === "failed");
  return {
    classification: failed.length > 0 ? "domain" : "success",
    diagnostics: failed.map((check) => ({
      code: "doctor-check-failed",
      details: { check: check.id },
      message: check.message,
      severity: "error" as const,
    })),
    result: toJson(report),
  };
};

/**
 * Adds one `extension-needed` diagnostic per need to an outcome, without changing its
 * classification: a need never makes a command partial. `details` holds the extension, the sources,
 * the kinds and the command that turns it on, as argv.
 */
export const withExtensionNeeds = (
  outcome: PublicOutcome,
  needs: ReadonlyArray<ExtensionNeed>,
  severity: "info" | "warning" = "warning",
): PublicOutcome =>
  needs.length === 0
    ? outcome
    : {
        ...outcome,
        diagnostics: [
          ...outcome.diagnostics,
          ...needs.map((need) => ({
            code: "extension-needed",
            details: {
              extension: need.extension,
              sources: [...need.sources],
              kinds: [...need.kinds],
              next: ["tack", "extension", "enable", need.extension],
            },
            message: extensionNeedText(need),
            severity,
          })),
        ],
      };
