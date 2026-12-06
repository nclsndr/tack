import { Effect, Match, Schema, Stdio, Stream } from "effect";
import { adapterIds } from "../../domain/adapters/adapter.ts";
import type { SourceFinding } from "../../domain/sources/source-check.ts";
import type { PlannedInitialization } from "../../features/registration/preview-base.ts";
import { addSource } from "../../features/registration/source-add.ts";
import {
  scaffoldPlanJson,
  SourceAddRequestError,
  type SourceConfig,
  type SourceConfigInvalidError,
} from "../../features/sources/source-scaffold.ts";
import { SourceRegistrationPlanSchema } from "../../features/sources/source.ts";
import type { StateOptions } from "../../services/state-store.ts";
import {
  syncApplicationPayload,
  syncPlanPayload,
  syncWarnings,
  toJson,
  withExtensionNeeds,
} from "../envelope/outcomes.ts";
import { sourceExtensionNeeds } from "../../domain/extensions/extension-need.ts";
import { enabledExtensionsOrNone } from "../../features/extensions/extensions.ts";
import type { PublicOutcome } from "../envelope/public-outcome.ts";
import type { OutcomeBuilders } from "@tackup/definitions";
import type { sourceAdd } from "../commands/sources.ts";

/** Diagnostic details without the ones a finding or an issue leaves out. */
const definedDetails = (details: Readonly<Record<string, string | number | undefined>>) =>
  Object.fromEntries(
    Object.entries(details).filter(
      (detail): detail is [string, string | number] => detail[1] !== undefined,
    ),
  );

/** Each error a source's check finds, as a diagnostic naming its file. */
const findingProblems = (findings: ReadonlyArray<SourceFinding>) =>
  findings.flatMap((finding) =>
    finding.severity === "error"
      ? [
          {
            code: finding.code,
            message: finding.message,
            severity: "error" as const,
            // The file always, and the field and its line when the finding names them.
            details: definedDetails({
              file: finding.file,
              field: finding.field,
              line: finding.line,
            }),
          },
        ]
      : [],
  );

/**
 * Each error a planned declaration finds, on the declaration as a whole or under one of its
 * entries, as a diagnostic naming its file.
 */
const scaffoldProblems = (plan: Parameters<typeof scaffoldPlanJson>[0]) =>
  findingProblems([...plan.findings, ...plan.entries.flatMap((entry) => entry.findings)]);

/**
 * A config that does not validate: one diagnostic per issue, each with the field and the line in
 * the config it concerns, so every issue can be fixed before the next preview.
 */
const invalidConfig = (error: SourceConfigInvalidError): PublicOutcome => ({
  classification: "invalid-configuration",
  diagnostics: error.issues.map((issue) => ({
    code: error.code,
    message: issue.message,
    severity: "error",
    details: definedDetails({ config: error.config, field: issue.field, line: issue.line }),
  })),
  next: [["tack", "guide", "tack-yaml"]],
});

/**
 * The JSON `source add --config` takes: the flag's value itself, or standard input for `-`. Standard
 * input that cannot be read is refused with `config-unreadable`. A value is never read as a path.
 */
const readConfig = Effect.fnUntraced(function* (config: string) {
  if (config !== "-") return { text: config, origin: "argument" } satisfies SourceConfig;
  const stdio = yield* Stdio.Stdio;
  const text = yield* stdio.stdin.pipe(
    Stream.decodeText(),
    Stream.mkString,
    Effect.mapError(
      (cause) =>
        new SourceAddRequestError({
          code: "config-unreadable",
          message: `Tack could not read the --config declaration from standard input: ${cause.message}`,
        }),
    ),
  );
  return { text, origin: "standard-input" } satisfies SourceConfig;
});

/**
 * What a preview tells about the state its `--apply` initializes, as plain registration would: the
 * default state directory and the harnesses found in the home. Nothing when the state exists.
 */
export const initializationNotice = (initialization: PlannedInitialization | undefined) => {
  if (initialization === undefined) return [];
  const { stateDirectory, enabledAdapters } = initialization;
  const enables =
    enabledAdapters.length === 0
      ? "; no agent harness folder was found in this home, so no adapter is enabled"
      : ` and enables the adapters of the agent harnesses found in this home: ${enabledAdapters.join(", ")}`;
  return [
    {
      code: "state-initialization-planned",
      severity: "info" as const,
      message: `Tack state does not exist yet: --apply initializes it at ${stateDirectory}${enables}.`,
      details: { stateDirectory, enabledAdapters },
    },
  ];
};

const encodeRegistrationPlan = Schema.encodeSync(SourceRegistrationPlanSchema);

/**
 * The warnings of a source's delivery, as its sync reports them, but for the source's own catalog
 * problems: the source's check already reports each of them.
 */
const warningsOf = (warnings: ReturnType<typeof syncWarnings>) =>
  warnings.flatMap((warning) =>
    warning.code === "catalog-quarantined" || warning.code === "source-unhealthy"
      ? []
      : [{ ...warning, severity: "warning" as const }],
  );

/**
 * Previews registering a source, and registers it with --apply, as `addSource` does. A config that
 * does not validate reports each of its issues.
 */
export const sourceAddOutcome = Effect.fnUntraced(
  function* (
    stateOptions: StateOptions,
    outcome: OutcomeBuilders<typeof sourceAdd.payloads, PublicOutcome>,
    invocation: {
      readonly sourcePath: string;
      readonly apply?: boolean;
      readonly config?: string;
    },
  ) {
    const config =
      invocation.config === undefined ? undefined : yield* readConfig(invocation.config);
    // Read before registering writes state: registering changes no switch.
    const enabled = yield* enabledExtensionsOrNone(stateOptions);
    const addition = yield* addSource(stateOptions, {
      sourcePath: invocation.sourcePath,
      apply: invocation.apply === true,
      config,
    });
    return Match.valueTags(addition, {
      "registration-preview": ({ plan, initialization, delivery }) => {
        const problems = findingProblems(plan.inspection.findings);
        const warnings = warningsOf(syncWarnings({ plan: delivery.plan }));
        const needs = sourceExtensionNeeds(
          plan.name ?? plan.sourcePath,
          plan.inspection.counts,
          enabled,
        );
        return withExtensionNeeds(
          {
            classification:
              problems.length + warnings.length === 0 ? ("success" as const) : ("partial" as const),
            diagnostics: [...problems, ...warnings, ...initializationNotice(initialization)],
            next: [["tack", "source", "add", plan.sourcePath, "--apply"]],
            plan: toJson(
              encodeRegistrationPlan({
                ...plan,
                delivery: syncPlanPayload(delivery.plan, undefined),
                registrationId: delivery.registrationId,
              }),
            ),
          },
          needs,
          "info",
        );
      },
      // The JSON is not echoed back: the view says to run the same command with --apply.
      "scaffold-preview": (preview) => {
        // A resource the declaration finds but cannot read is a problem of the preview, not a success.
        const problems = scaffoldProblems(preview.plan);
        if (preview.loadsNothing !== undefined)
          return {
            classification: "partial" as const,
            diagnostics: [
              ...problems,
              {
                code: preview.loadsNothing.code,
                message: preview.loadsNothing.message,
                severity: "warning" as const,
              },
            ],
            next: [],
            plan: toJson(scaffoldPlanJson(preview.plan)),
          };
        const { delivery } = preview;
        const warnings = warningsOf(syncWarnings(delivery));
        return {
          classification:
            problems.length + warnings.length === 0 ? ("success" as const) : ("partial" as const),
          diagnostics: [...problems, ...warnings, ...initializationNotice(preview.initialization)],
          next: [],
          plan: toJson(
            scaffoldPlanJson({
              ...preview.plan,
              delivery: syncPlanPayload(delivery.plan, undefined),
              registrationId: delivery.registrationId,
            }),
          ),
        };
      },
      registered: ({ source, scaffold, delivery, projectToRegister }) => {
        const warnings = warningsOf(syncWarnings(delivery));
        // With no adapter turned on there is nothing to link yet: the source is registered, as asked.
        const problems = warnings.filter(({ code }) => code !== "no-adapters-enabled");
        const needs = sourceExtensionNeeds(source.name, source.inspection.counts, enabled);
        return withExtensionNeeds(
          {
            ...outcome.applied({
              ...source,
              delivery: syncPlanPayload(delivery.plan, undefined),
              delivered: syncApplicationPayload(delivery.plan, delivery.applied),
            }),
            classification: problems.length === 0 ? ("success" as const) : ("partial" as const),
            diagnostics: warnings,
            // Problems the check found come first; then an adapter to turn on when none is, and the
            // project that would receive the resources.
            next: [
              ...(source.inspection.findings.length === 0
                ? []
                : [["tack", "source", "check", source.name ?? source.registration.canonicalPath]]),
              ...(problems.length === warnings.length
                ? []
                : [["tack", "adapter", "enable", ...adapterIds.slice(0, 1)]]),
              ...(projectToRegister === undefined ? [] : [projectToRegister]),
            ],
            ...(scaffold === undefined ? {} : { plan: toJson(scaffoldPlanJson(scaffold)) }),
          },
          needs,
          "info",
        );
      },
    });
  },
  Effect.catchTag("SourceConfigInvalidError", (error) => Effect.succeed(invalidConfig(error))),
);
