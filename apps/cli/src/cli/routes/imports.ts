import { Effect } from "effect";
import { applyImport, previewImport, type ImportRequest } from "../../features/imports/import.ts";
import { inspectImports } from "../../features/imports/import-inspect.ts";
import type { ImportPlan } from "../../domain/imports/import-schema.ts";
import { planImportRemoval, removeImport } from "../../features/imports/import-removal.ts";
import { readInvocationSnapshot } from "../../features/snapshot/command-snapshot.ts";
import { resultOutcome, toJson } from "../envelope/outcomes.ts";
import type { PublicOutcome } from "../envelope/public-outcome.ts";
import { implement } from "./route.ts";
import { checkImports } from "../../features/imports/import-check.ts";
import { importAdd, importCheck, importList, importRemove } from "../commands/imports.ts";
import {
  importAddView,
  importCheckView,
  importListView,
  importRemoveView,
  upstreamNotCheckedCode,
} from "../human/import-views.ts";

const planDiagnostics = (plan: ImportPlan): PublicOutcome["diagnostics"] => [
  ...(plan.outcome === "needs-selection"
    ? [
        {
          code: "import-selection-required",
          message:
            "Several skills can be imported. Choose with --skill NAME (repeatable) or --all.",
          severity: "info" as const,
        },
      ]
    : []),
  ...(plan.outcome === "needs-destination" || plan.destination === undefined
    ? [
        {
          code: "import-destination-required",
          message: "--apply needs --into SOURCE[:FOLDER], the source that receives the skills.",
          severity: "info" as const,
        },
      ]
    : []),
  ...(plan.outcome === "refused" && plan.refusal !== undefined
    ? [
        {
          code: plan.refusal.code,
          message: plan.refusal.message,
          severity: "warning" as const,
        },
      ]
    : []),
  ...(plan.outcome === "nothing-importable"
    ? [
        {
          code: "import-nothing-importable",
          message:
            "Nothing in this location can be imported. Scope it to a folder, or search deeper with --full-depth.",
          severity: "info" as const,
        },
      ]
    : []),
];

const requestOf = (invocation: {
  readonly location: string;
  readonly into?: string;
  readonly skills: ReadonlyArray<string>;
  readonly all: boolean;
  readonly fullDepth: boolean;
}): ImportRequest => ({
  location: invocation.location,
  ...(invocation.into === undefined ? {} : { into: invocation.into }),
  skills: invocation.skills,
  all: invocation.all,
  fullDepth: invocation.fullDepth,
});

/** `tack import`, `import add` and `import remove`: skills copied into a source you own. */
export const importCommands = [
  implement(importList, {
    view: importListView,
    run: (_, { stateOptions }) =>
      readInvocationSnapshot(stateOptions).pipe(
        Effect.flatMap(({ state }) => inspectImports(state)),
        Effect.map(resultOutcome),
      ),
  }),
  implement(importAdd, {
    view: importAddView,
    run: (invocation, { stateOptions }) =>
      invocation.apply
        ? applyImport(stateOptions, requestOf(invocation)).pipe(
            Effect.map(({ plan, applied }): PublicOutcome => ({
              classification: "success",
              diagnostics: [],
              plan: toJson(plan),
              applied: toJson(applied),
            })),
          )
        : previewImport(stateOptions, requestOf(invocation)).pipe(
            Effect.map((plan): PublicOutcome => ({
              classification: "success",
              diagnostics: planDiagnostics(plan),
              plan: toJson(plan),
            })),
          ),
  }),
  implement(importCheck, {
    view: importCheckView,
    run: (invocation, { stateOptions, outcome }) =>
      checkImports(stateOptions, invocation).pipe(
        Effect.map(({ kind: _kind, ...check }) =>
          outcome.result(check, {
            // An upstream that was not compared leaves the others checked, so the run is partial.
            warnings: check.imports.flatMap((entry) =>
              entry.upstream.state === "not-checked"
                ? [
                    {
                      code: upstreamNotCheckedCode,
                      message: `${entry.reference}: ${entry.upstream.message}`,
                      details: { reference: entry.reference, reason: entry.upstream.code },
                    },
                  ]
                : [],
            ),
          }),
        ),
      ),
  }),
  implement(importRemove, {
    view: importRemoveView,
    run: (invocation, { stateOptions }) =>
      invocation.apply
        ? removeImport(stateOptions, invocation.reference, invocation.force).pipe(
            Effect.map(({ plan, applied }): PublicOutcome => ({
              classification: "success",
              diagnostics: [],
              // Absent when the apply only finished an earlier interrupted removal of this skill.
              ...(plan === undefined ? {} : { plan: toJson(plan) }),
              applied: toJson(applied),
            })),
          )
        : planImportRemoval(stateOptions, invocation.reference, invocation.force).pipe(
            Effect.map((plan): PublicOutcome => ({
              classification: "success",
              diagnostics: [],
              plan: toJson(plan),
            })),
          ),
  }),
] as const;
