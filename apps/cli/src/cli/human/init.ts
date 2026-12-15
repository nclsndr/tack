import { Option } from "effect";
import { andList } from "../../domain/word-lists.ts";
import type { ReconciliationApplyResult } from "../../domain/reconciliation/reconciliation-application-schema.ts";
import type { ReconciliationUnitPlan } from "../../domain/reconciliation/reconciliation-schema.ts";
import type {
  InitApplicationSchema,
  InitPlanSchema,
} from "../../domain/setup/machine-init-schema.ts";
import { adapterIds } from "../../domain/adapters/adapter.ts";
import type { AdapterId } from "../../domain/adapters/adapter-schema.ts";
import { argvLine } from "../../domain/hints/next-commands.ts";
import { commandLine } from "../envelope/command-line.ts";
import type { HumanView } from "./human-view.ts";
import { handMadeLines } from "./hand-made.ts";
import { linkableKinds } from "../../domain/resources/kinds.ts";
import { attentionOf, repeatedByRows, unitSections, workOf } from "./plan.ts";
import type { Style } from "./style.ts";
import { hookEntriesSection, settingsEntryCounts } from "./hook-entries.ts";
import { cell, wrapText } from "./text.ts";
import {
  diagnosticLines,
  factRows,
  type FactRow,
  headerLines,
  hintLines,
  kindPlurals,
  needAttention,
  plural,
  sections,
  withoutPayload,
} from "./view.ts";

type InitPlan = typeof InitPlanSchema.Type;
type InitApplication = typeof InitApplicationSchema.Type;

const sum = (units: ReadonlyArray<ReconciliationUnitPlan>, count: typeof workOf) =>
  units.reduce((total, unit) => total + count(unit), 0);

/** The links a run applied with `tag`, for every adapter or only for `adapter`. */
const appliedLinks = (
  applied: ReconciliationApplyResult | null,
  tag: "link-create" | "link-remove",
  adapter?: AdapterId,
) =>
  (applied?.units ?? [])
    .filter((unit) => adapter === undefined || unit.adapter === adapter)
    .flatMap((unit) => unit.actions)
    .filter((outcome) => outcome._tag === "applied" && outcome.action._tag === tag);

/** A comma after every cell of a list but the last. */
const listed = (texts: ReadonlyArray<string>, paint?: (text: string) => string) =>
  texts.map((text, index) => cell(`${text}${index < texts.length - 1 ? "," : ""}`, paint));

/**
 * The adapters, by what init did with them: each enabled one on its own line, with the links this run
 * made for it when this run enabled it; then the ones found and left off; then the ones not found.
 * With `--adapter` nothing was looked for, so only the enabled ones are listed, without a home.
 */
const adapterRows = (
  { adapters }: InitPlan,
  applied: InitApplication,
  style: Style,
): ReadonlyArray<FactRow> => {
  const enabled = [...adapters.enabled, ...adapters.toEnable];
  const home = (adapter: AdapterId) => {
    const detection = adapters.detection.find((entry) => entry.adapter === adapter);
    return detection?.found === true ? ` ${style.path(detection.home)}` : "";
  };
  const enabledRows = adapterIds
    .filter((adapter) => enabled.includes(adapter))
    .map((adapter, index): FactRow => [
      index === 0 ? "enabled" : "",
      [
        cell(`${adapter}${home(adapter)}`),
        ...(applied.adaptersEnabled.includes(adapter) === true
          ? [
              cell(
                `· enabled now, ${plural(appliedLinks(applied.user.resources, "link-create", adapter).length, "link")}`,
                style.dim,
              ),
            ]
          : []),
      ],
    ]);
  const notFound = adapters.detection.filter(
    ({ adapter, found }) => found === false && enabled.includes(adapter) === false,
  );
  return [
    ...enabledRows,
    ...(adapters.notEnabled.length === 0
      ? []
      : [
          [
            "not enabled",
            listed(adapters.notEnabled.map((adapter) => `${adapter}${home(adapter)}`)),
          ] satisfies FactRow,
        ]),
    ...(notFound.length === 0
      ? []
      : [
          [
            "not found",
            listed(
              notFound.map(({ adapter, home: folder }) => `${adapter} ${style.path(folder)}`),
              style.dim,
            ),
          ] satisfies FactRow,
        ]),
  ];
};

/** What the run linked, by kind, what it removed and what failed. */
const linkedText = (applied: ReconciliationApplyResult | null) => {
  const outcomes = applied?.units.flatMap((unit) => unit.actions) ?? [];
  const created = appliedLinks(applied, "link-create");
  const linked = linkableKinds.flatMap((kind) => {
    const count = created.filter(
      (outcome) =>
        outcome.action._tag === "link-create" && outcome.action.evidence.address.kind === kind,
    ).length;
    return count === 0 ? [] : [plural(count, kind, kindPlurals[kind])];
  });
  const removed = appliedLinks(applied, "link-remove").length;
  const failed = outcomes.filter((outcome) => outcome._tag === "failed").length;
  return [
    ...(created.length === 0 ? [] : [`Linked ${andList(linked)} at user scope.`]),
    ...(removed === 0 ? [] : [`Removed ${plural(removed, "link")}.`]),
    ...(failed === 0 ? [] : [`${plural(failed, "link")} failed.`]),
  ];
};

/** The first sentence: what the run wrote, or that nothing was left to write. */
const statement = (
  plan: InitPlan,
  applied: InitApplication,
  counts: { readonly attention: number; readonly entries: number },
  style: Style,
) => {
  const { attention, entries } = counts;
  const done = [
    ...(applied.state === "created" ? [`Created ${style.path(plan.stateDirectory)}.`] : []),
    ...(applied.adaptersEnabled.length === 0
      ? []
      : [`Enabled ${applied.adaptersEnabled.join(", ")}.`]),
    ...linkedText(applied.user.resources),
    ...(entries === 0 ? [] : [`Applied ${plural(entries, "hook entry change")}.`]),
  ];
  return [
    done.length === 0
      ? "Nothing was written: Tack was already set up on this machine."
      : done.join(" "),
    ...(attention === 0 ? [] : [`${needAttention(attention, "item")}.`]),
  ].join(" ");
};

/**
 * What to run next. A first run starts with the onboarding guide, for a person and an agent alike:
 * it takes them through sources, projects and links, asking before each change.
 */
const nextCommands = (plan: InitPlan, applied: InitApplication, attention: number) => {
  const first = applied.state === "created" ? [commandLine("guide", "onboarding")] : [];
  if (plan.adapters.enabled.length === 0 && plan.adapters.toEnable.length === 0)
    return [...first, commandLine("init", "--adapter", "claude")];
  return [
    ...first,
    ...(attention > 0 ? [commandLine("status", "--user")] : []),
    ...(plan.adapters.notEnabled.length === 0
      ? []
      : [commandLine("adapter-enable", ...plan.adapters.notEnabled)]),
    ...plan.extensionsNeeded.map(({ command }) => argvLine(command)),
    applied.state === "created" ? commandLine("source-add", "PATH") : commandLine("doctor"),
  ];
};

/**
 * `tack init`: what setting up this machine wrote, the harnesses it found, the user links and hook
 * entries in the same rows as `sync`, the hand-made entries it leaves alone, and what to run next.
 */
export const renderInit: HumanView<"init"> = (envelope, payloads, style) => {
  if (envelope.plan === null) return withoutPayload(envelope, undefined, style);
  const plan = Option.getOrUndefined(payloads.plan);
  const applied = Option.getOrUndefined(payloads.applied);
  if (plan === undefined || applied === undefined) return undefined;
  const resources = plan.user.resources;
  const units = resources?.units ?? [];
  const work = sum(units, workOf);
  const linkAttention = sum(units, attentionOf);
  const settingsEntries = plan.user.settingsEntries ?? [];
  // The hook entries of the files the run wrote, and its conflicts and files it could not write.
  const entries = settingsEntryCounts(settingsEntries, applied.user.settingsEntries ?? []);
  const attention = linkAttention + entries.attention;
  return sections(
    headerLines(envelope, "user", style),
    wrapText(
      statement(plan, applied, { attention, entries: entries.pending }, style),
      style.width,
    ).map((line) => style.dim(line)),
    factRows(adapterRows(plan, applied, style), style),
    ...(resources === null || (work === 0 && linkAttention === 0)
      ? []
      : unitSections(resources, applied.user.resources ?? undefined, style)),
    ...hookEntriesSection(settingsEntries, applied.user.settingsEntries ?? [], style),
    handMadeLines(plan.handMade, style),
    diagnosticLines(
      envelope.diagnostics.filter(({ code }) => repeatedByRows.has(code) === false),
      style,
    ),
    hintLines(nextCommands(plan, applied, attention), style),
  );
};
