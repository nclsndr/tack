import { Option, Schema } from "effect";
import type { ProfileCheckReport } from "../../domain/profiles/profile-schema.ts";
import type { Style } from "./style.ts";
import type { PublicEnvelope } from "../envelope/public-outcome.ts";
import type { HumanView } from "./human-view.ts";
import { ProfileDeliveryApplicationSchema } from "../../features/profiles/profile-apply.ts";
import {
  deliveryMemberName,
  skipNote,
  type ProfileDeliverySkip,
} from "../../domain/profiles/profile-delivery.ts";
import type { ResourceAddress } from "../../domain/sources/catalog-schema.ts";
import { bundleSourceLabel } from "../../domain/bundles/bundle-registration.ts";
import { MountPlanSchema } from "../../domain/links/mount-schema.ts";
import { SettingsFilePlanSchema } from "../../domain/settings-entries/plan-schema.ts";
import {
  ReconciliationPlanSchema,
  ReconciliationSelectionSchema,
} from "../../domain/reconciliation/reconciliation-schema.ts";
import { unitSections } from "./plan.ts";
import { hookEntriesSection } from "./hook-entries.ts";
import { docsRows } from "./removal-rows.ts";
import { addressText, diagnosticLines, headerLines, issueLines, sections } from "./view.ts";
import { pathFrom } from "./text.ts";

/**
 * A delivery note with the member it opens with named by its shortest reference, as every other
 * human view names a resource, and the destination it ends with shown relative to the target when
 * the application has one; a note about no member is shown as it is.
 */
const labelledNote = (
  note: string,
  members: ReadonlyArray<ResourceAddress>,
  targets: ReadonlyArray<string>,
  style: Style,
): string => {
  const member = members.find((address) => note.startsWith(`${deliveryMemberName(address)}:`));
  if (member === undefined) return note;
  const rest = note.slice(deliveryMemberName(member).length);
  const arrow = rest.indexOf(" → /");
  return `${addressText(member, style)}${
    arrow === -1
      ? rest
      : `${rest.slice(0, arrow)} → ${destinationText(rest.slice(arrow + " → ".length), targets, style)}`
  }`;
};

/**
 * A destination relative to the one target of an application, as `sync` shows it; across several
 * targets a relative path would not say which one, so it stays whole.
 */
const destinationText = (destination: string, targets: ReadonlyArray<string>, style: Style) => {
  const [target] = targets;
  return targets.length === 1 && target !== undefined
    ? pathFrom(target, destination, style)
    : style.path(destination);
};

/** The same direct/required inventory in CLI output and browse review. */
export const profileCheckLines = (
  report: ProfileCheckReport,
  style: Style,
): ReadonlyArray<string> => [
  `Structure: ${report.structural} · Source linkage: ${report.linkage}`,
  `Direct members (${report.direct.length})`,
  ...report.direct.map((address) => `  ${addressText(address, style)}`),
  `Required dependencies (${report.required.length})`,
  ...report.required.map((address) => `  ${addressText(address, style)}`),
  ...report.findings.flatMap((finding) => [
    ...issueLines(finding, 0, style),
    `  ${style.path(finding.file)}${finding.field === undefined ? "" : ` · ${finding.field}`}`,
    `  Fix: ${finding.remedy}`,
  ]),
];

/**
 * The sync plan a profile application carries and the sync it applied, as its payload publishes
 * them. A refused application carries no sync plan.
 */
const decodeDelivery = Schema.decodeUnknownOption(
  Schema.Struct({
    plan: Schema.Struct({
      sync: Schema.Struct({
        resources: Schema.Struct({
          plan: ReconciliationPlanSchema,
          selection: ReconciliationSelectionSchema,
        }),
        mounts: Schema.Array(MountPlanSchema),
        settingsEntries: Schema.optionalKey(Schema.Array(SettingsFilePlanSchema)),
      }),
    }),
    applied: Schema.optionalKey(ProfileDeliveryApplicationSchema),
  }),
);

/**
 * The delivery a profile application plans or made, with the rows `sync` shows: one block per
 * adapter and target with each destination relative to that target, then the docs links and the
 * hook entries it writes into harness settings files.
 */
const deliverySections = (
  envelope: PublicEnvelope,
  style: Style,
): ReadonlyArray<ReadonlyArray<string>> => {
  const decoded = decodeDelivery({
    plan: envelope.plan,
    ...(envelope.applied === null ? {} : { applied: envelope.applied }),
  });
  if (Option.isNone(decoded)) return [];
  const { plan, applied } = decoded.value;
  const { resources } = plan.sync;
  return [
    ...unitSections(
      { ...resources.plan, selection: resources.selection },
      applied?.resources,
      style,
    ),
    ...(applied === undefined
      ? plan.sync.mounts.map((docs) => docsRows(docs.actions, undefined, style))
      : applied.mounts.map((docs) =>
          docsRows(
            docs.actions.map((outcome) => outcome.action),
            docs.actions,
            style,
          ),
        )
    ).flatMap((rows) => (rows.length === 0 ? [] : [[style.bold("Docs links"), ...rows]])),
    ...hookEntriesSection(plan.sync.settingsEntries ?? [], applied?.settingsEntries, style),
  ];
};

/**
 * The style a bundle application reads with: a source the bundle retains is named by the local
 * label it is registered under, which a preview's catalog does not hold yet.
 */
const withBundleLabels = (
  style: Style,
  sources: ReadonlyArray<{ readonly sourceKey: string; readonly registrationId: string }>,
  identity: string,
): Style => {
  const labels = new Map(
    sources.map((source) => [
      source.registrationId,
      bundleSourceLabel({ identity, sourceKey: source.sourceKey }),
    ]),
  );
  const source = (registrationId: string) => {
    const known = style.source(registrationId);
    const label = labels.get(registrationId);
    return known === registrationId && label !== undefined ? label : known;
  };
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

/** One section per adapter that cannot take some members: each member, and why it is skipped. */
const skippedSections = (
  skipped: ReadonlyArray<ProfileDeliverySkip>,
  members: ReadonlyArray<ResourceAddress>,
  targets: ReadonlyArray<string>,
  style: Style,
): ReadonlyArray<ReadonlyArray<string>> =>
  [...new Set(skipped.map((skip) => skip.adapter))].map((adapter) => [
    `Skipped for ${adapter}`,
    ...skipped
      .filter((skip) => skip.adapter === adapter)
      .map((skip) => `  ${labelledNote(skipNote(skip), members, targets, style)}`),
  ]);

/** Renders fixed intent, physical destinations and the ownership-safe delivery diff. */
export const renderProfileApply: HumanView<"profile-apply" | "bundle-apply"> = (
  envelope,
  payloads,
  base,
) => {
  if (Option.isNone(payloads.plan)) return undefined;
  const report = payloads.plan.value;
  const style =
    report.kind === "profile-apply" || report.bundle === undefined
      ? base
      : withBundleLabels(base, report.sources, report.bundle.identity);
  const members = [...report.direct, ...report.required];
  // A skipped member is listed under its adapter, not among the delivery notes.
  const skipNotes = new Set(report.delivery.skipped.map(skipNote));
  return sections(
    headerLines(envelope, undefined, style),
    [
      `Fixed profile ${report.reference}${report.refused ? " · refused before mutation" : envelope.applied === null ? " · preview" : " · intent retained"}`,
      ...(report.kind === "profile-apply" || report.bundle === undefined
        ? []
        : [
            `Verified bundle: ${report.bundle.identity}`,
            ...report.sources.map((source) => {
              const sent = report.bundle?.sources.find((entry) => entry.key === source.sourceKey);
              return `Retained source ${style.source(source.registrationId)} · from ${sent?.name ?? source.sourceKey} · ${style.path(source.path)}`;
            }),
          ]),
      ...report.targets.map((root) => `Target: ${style.path(root)}`),
      `Existing selection: ${report.existing.length === 0 ? "none (computed defaults do not count)" : report.existing.join(", ")}`,
    ],
    [
      `Direct members (${report.direct.length})`,
      ...report.direct.map((address) => `  ${addressText(address, style)}`),
      `Required dependencies (${report.required.length})`,
      ...report.required.map((address) => `  ${addressText(address, style)}`),
    ],
    report.delivery.notes
      .filter((note) => skipNotes.has(note) === false)
      .map((note) => labelledNote(note, members, report.targets, style)),
    ...skippedSections(report.delivery.skipped, members, report.targets, style),
    ...deliverySections(envelope, style),
    report.findings.flatMap((finding) => issueLines(finding, 0, style)),
    diagnosticLines(envelope.diagnostics, style),
    [
      "Ambient user instructions and release-owned skills remain outside this target's profile control.",
    ],
  );
};
