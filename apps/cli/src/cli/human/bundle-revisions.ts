import type {
  BundleRevisionOutcome,
  BundleRevisionPlan,
  BundleUse,
} from "../../domain/state/bundle-revision-schema.ts";
import { rowLines, type Row } from "./removal-rows.ts";
import type { Style } from "./style.ts";
import { cell } from "./text.ts";
import { namespaceText, plural } from "./view.ts";

/** What a command does with the bundle revisions: its plan, and what applying it did. */
type BundleRevisionReport = {
  readonly plan: BundleRevisionPlan | undefined;
  readonly applied: ReadonlyArray<BundleRevisionOutcome> | undefined;
};

/** A source a bundle provides, with the local label it is registered under. */
type LabelledSource = BundleRevisionPlan["removed"][number]["sources"][number];

/** The sources of the revisions a plan removes, which no catalog names once they are gone. */
export const removedSources = (
  plan: BundleRevisionPlan | undefined,
): ReadonlyArray<LabelledSource> => (plan?.removed ?? []).flatMap(({ sources }) => sources);

/** The style that names each of `sources` by its label, whether or not the catalog holds it. */
export const withBundleLabels = (style: Style, sources: ReadonlyArray<LabelledSource>): Style => {
  const labels = new Map(sources.map(({ registrationId, label }) => [registrationId, label]));
  const source = (registrationId: string) =>
    labels.get(registrationId) ?? style.source(registrationId);
  return {
    ...style,
    source,
    // Only a source the catalog cannot name changes; a known one keeps the shortest reference.
    reference: (address) =>
      source(address.sourceRegistrationId) === style.source(address.sourceRegistrationId)
        ? style.reference(address)
        : `${source(address.sourceRegistrationId)}:${address.name}`,
  };
};

/** One thing that refers to a bundle revision, as the reason the revision stays. */
const useText = (use: BundleUse, style: Style): string => {
  switch (use._tag) {
    case "fixed-application":
      return `the fixed profile ${use.profileName} of ${namespaceText(use.namespace, "prose")}`;
    case "include":
      return `the pick of ${use.kind} ${use.name} in ${namespaceText(use.namespace, "prose")}`;
    case "profile-layer":
      return `the enabled profile ${use.profileName} of ${namespaceText(use.namespace, "prose")}`;
    case "docs-attachment":
      return `the docs ${use.name} attached to project ${use.projectName}`;
    case "link":
      return `the link at ${style.path(use.destinationPath)}`;
    case "pending-removal":
      return `the removal Tack still owes at ${style.path(use.destinationPath)}`;
    case "interrupted-change":
      return `the interrupted change at ${style.path(use.destinationPath)}`;
    case "hook-entry":
      return `the entry of the hook ${use.hook} in ${style.path(use.settingsPath)}`;
    // Coverage skip: the exhaustive never guard cannot run for a well-typed use.
    /* v8 ignore next -- @preserve */
    default: {
      const exhaustive: never = use;
      return exhaustive;
    }
  }
};

const keptRow = ({ path, uses }: BundleRevisionPlan["kept"][number], style: Style): Row => ({
  cells: [cell("! keep", style.yellow), cell(style.path(path))],
  notes: uses.map((use) => `stays for ${useText(use, style)}`),
  paintNotes: style.yellow,
});

const removedRow = (
  { path, sources, excludes }: BundleRevisionPlan["removed"][number],
  style: Style,
): Row => ({
  cells: [cell("− remove", style.red), cell(style.path(path))],
  notes: [
    "nothing refers to it any more",
    ...sources.map(({ label }) => `frees the label ${label}`),
    ...excludes.map(
      ({ address, namespace }) =>
        `its exclude goes too: ${address.kind} ${address.name} in ${namespaceText(namespace, "prose")}`,
    ),
  ],
  paintNotes: style.dim,
});

const outcomeRow = (outcome: BundleRevisionOutcome, style: Style): Row =>
  outcome._tag === "kept"
    ? keptRow(outcome, style)
    : {
        cells: [
          outcome._tag === "removed" ? cell("✓ removed", style.green) : cell("✗ failed", style.red),
          cell(style.path(outcome.path)),
        ],
        // The diagnostics of the run say why a payload stays.
        notes: [],
        paintNotes: style.dim,
      };

/**
 * The bundle revisions a command removes, or once applied what became of each, then those its plan
 * says stay, each with everything that still refers to it.
 */
export const bundleRevisionsSection = (
  { plan, applied }: BundleRevisionReport,
  style: Style,
): ReadonlyArray<string> =>
  plan === undefined
    ? []
    : [
        style.bold("Bundle revisions"),
        ...rowLines(
          [
            ...(applied === undefined
              ? plan.removed.map((revision) => removedRow(revision, style))
              : applied.map((outcome) => outcomeRow(outcome, style))),
            ...plan.kept.map((revision) => keptRow(revision, style)),
          ],
          style,
        ),
      ];

/** Summary phrases: `1 bundle revision to remove`, or `1 bundle revision removed`. */
export const bundleRevisionsSummary = ({
  plan,
  applied,
}: BundleRevisionReport): ReadonlyArray<string> => {
  const phrase = (count: number, words: string) =>
    count === 0 ? [] : [`${plural(count, "bundle revision")} ${words}`];
  if (applied === undefined) return phrase(plan?.removed.length ?? 0, "to remove");
  const removed = applied.filter(({ _tag }) => _tag === "removed").length;
  return [...phrase(removed, "removed"), ...phrase(applied.length - removed, "not removed")];
};
