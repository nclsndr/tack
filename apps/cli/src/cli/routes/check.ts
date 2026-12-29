import { everyTargetIsPath } from "@tackup/definitions";
import { Effect } from "effect";
import type { CheckReport } from "../../domain/check/check-schema.ts";
import { resourceKinds } from "../../domain/resources/kinds.ts";
import { runChecks } from "../../features/check/check-paths.ts";
import {
  type CheckFallback,
  type CheckTargets,
  resolveCheckTargets,
} from "../../features/check/check-targets.ts";
import { outcomeForError } from "../envelope/errors.ts";
import { bundleCheckInput } from "../../features/check/path-discovery.ts";
import { withNestedSources } from "../../features/check/nested-sources.ts";
import { argvLine } from "../../domain/hints/next-commands.ts";
import { filledSlots } from "../../features/slots/extension-slots.ts";
import type { StateOptions } from "../../services/state-store.ts";
import { bundleCheck, profileCheck, sourceCheck } from "../commands/check.ts";
import { EnabledExtensions } from "../commands/enabled-extensions.ts";
import { toJson } from "../envelope/outcomes.ts";
import { renderCheck } from "../human/check.ts";
import { implement } from "./route.ts";

/**
 * Says that the extension owning Markdown documents is off, so the check found documents and ran none of
 * its rules on them or on the reader settings of the docs that hold them, and how to turn it on.
 */
const documentRulesOff = (extension: string, documents: ReadonlyArray<string>) => ({
  code: "extension-needed",
  details: {
    extension,
    kinds: ["docs"],
    paths: [...documents],
    next: ["tack", "extension", "enable", extension],
  },
  message: `The check found ${documents.length === 1 ? "a document" : `${documents.length} documents`}, which the ${extension} extension checks, and it is off on this machine. Run tack extension enable ${extension} to check their figures, icons, components, imports and frontmatter, and any reader settings.`,
  severity: "info" as const,
});

/** Says that a one-word target named no registration, so the check read the folder of that name. */
const checkedFolder = ({ target, folder }: CheckFallback) => ({
  code: "check-target-folder",
  details: { target, folder },
  message: `No registered source has the label ${target}, so the check read the folder ${folder}.`,
  severity: "info" as const,
});

/**
 * Says that a check of paths could not read Tack's state, so it knows no registered source: only
 * the built-in sources hold a label and the name of a guidance skill. The causes are the errors a
 * command that needs the state fails with.
 */
const stateUnreadable = (error: NonNullable<CheckTargets["stateUnreadable"]>) => {
  const causes = outcomeForError(error).diagnostics;
  return {
    code: "check-state-unreadable",
    details: { causes: causes.map(({ code }) => code) },
    message: `The check read no registered source, as Tack's state cannot be read: ${causes.map(({ message }) => message).join(" ")}`,
    severity: "warning" as const,
  };
};

/** The outcome of one check report: errors exit 1, and each finding's remedy names its next. */
const reportOutcome = (
  report: CheckReport,
  diagnostics: ReadonlyArray<
    ReturnType<typeof documentRulesOff | typeof checkedFolder | typeof stateUnreadable>
  >,
) => ({
  classification: report.summary.errors > 0 ? ("domain" as const) : ("success" as const),
  diagnostics: [...diagnostics],
  // The commands each finding's remedy names, such as source add for a folder of skills, once each.
  next: [
    ...new Map(
      report.findings
        .flatMap((finding) => finding.next ?? [])
        .map((argv) => [argvLine(argv), argv]),
    ).values(),
  ],
  result: toJson(report),
});

/** Checks the targets of `source check` or `profile check`, with the rules of the extensions on. */
const checkTargets = (
  verb: "source" | "profile",
  targets: ReadonlyArray<string>,
  stateOptions: StateOptions,
) =>
  Effect.gen(function* () {
    const enabled = [...(yield* EnabledExtensions)];
    const documentRules = yield* filledSlots(enabled, "checkRules");
    const resourceRules = yield* filledSlots(enabled, "checkResourceRules");
    const resolved = yield* resolveCheckTargets(verb, targets, stateOptions);
    const inputs = verb === "source" ? yield* withNestedSources(resolved.inputs) : resolved.inputs;
    const report = yield* runChecks(inputs, {
      documentationDetectors: documentRules.flatMap(({ fill }) => fill),
      resourceRules: resourceRules.flatMap(({ fill }) => fill),
      registrations: resolved.registrations,
      stateSources: resolved.stateSources,
    });
    const documentOwner = resourceKinds.docs.owner;
    const documents = report.checks.filter((item) => item.kind === "docs").map((item) => item.path);
    return reportOutcome(report, [
      ...(resolved.stateUnreadable === undefined
        ? []
        : [stateUnreadable(resolved.stateUnreadable)]),
      ...resolved.fallbacks.map(checkedFolder),
      ...(enabled.includes(documentOwner) || documents.length === 0
        ? []
        : [documentRulesOff(documentOwner, documents)]),
    ]);
  });

/** A profile check whose every target is a path reads no state; one by label or ID reads it, read-only. */
const pathsOnly = ({ targets }: { readonly targets: ReadonlyArray<string> }) =>
  everyTargetIsPath(targets);

/** The check verbs of the source, profile and bundle groups. */
export const checkCommands = [
  // A source check reads the state even for paths: a skill must not take a generated skill's name.
  implement(sourceCheck, {
    view: renderCheck,
    run: ({ targets }, { stateOptions }) => checkTargets("source", targets, stateOptions),
  }),
  implement(profileCheck, {
    stateless: pathsOnly,
    view: renderCheck,
    run: ({ targets }, { stateOptions }) => checkTargets("profile", targets, stateOptions),
  }),
  implement(bundleCheck, {
    stateless: true,
    view: renderCheck,
    run: ({ file }) =>
      bundleCheckInput(file).pipe(
        Effect.flatMap((input) => runChecks([input])),
        Effect.map((report) => reportOutcome(report, [])),
      ),
  }),
] as const;
