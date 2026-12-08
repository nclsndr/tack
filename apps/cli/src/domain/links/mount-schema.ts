import {
  ExtensionIdSchema,
  SourceRegistrationIdSchema,
  compareCodeUnits,
} from "@tackup/definitions";
import { Schema } from "effect";
import { posixPath as path } from "../identity/portable.ts";
import type { LinkEvidence, LinkRecord } from "./link-record-schema.ts";
import { CanonicalPathSchema } from "../identity/identity-schema.ts";
import { isStrictlyInside } from "../identity/path-containment.ts";
import { ProjectNameSchema } from "../projects/project-schema.ts";
import { SkillNameSchema } from "../sources/catalog-schema.ts";
import { sortedUnique } from "../identity/ordering.ts";
import { isMounted, mountedKinds, resourceKinds } from "../resources/kinds.ts";
import {
  PendingRemovalCauseSchema,
  PendingRemovalLastResultSchema,
  ReportedPendingRemovalSchema,
} from "./pending-removal-schema.ts";

/**
 * Mounts: the links an extension's sync asks the core for, one per resource and project root,
 * such as a docs mount. The core plans, proves, records and removes them whatever their owner;
 * every mount names its owner, which decides the kind it delivers.
 */

/** The one resource a mount delivers: a resource of a kind its owner mounts. */
const MountResourceSchema = Schema.Struct({
  kind: Schema.Literals(mountedKinds),
  sourceRegistrationId: SourceRegistrationIdSchema,
  name: SkillNameSchema,
});

export const MountLinkSchema = Schema.Struct({
  projectName: ProjectNameSchema,
  root: CanonicalPathSchema,
  resource: MountResourceSchema,
  destinationPath: CanonicalPathSchema,
  sourceDirectoryPath: CanonicalPathSchema,
}).check(
  Schema.makeFilter((entry) => {
    return isStrictlyInside(entry.root, entry.destinationPath)
      ? []
      : ["A mount must keep its destination inside its root."];
  }),
);
export type MountLink = typeof MountLinkSchema.Type;
/** The extension that owns a mount: the owner of the kind it delivers. */
export const ownerOf = (mount: Pick<MountLink, "resource">) =>
  resourceKinds[mount.resource.kind].owner;

/** The text of the `.gitignore` Tack writes in its own `.tack` folder: ignore all it holds. */
export const tackIgnoreText = "# Written by Tack: its links differ on every machine.\n*\n";

/**
 * The `.gitignore` of the `.tack` folder at a mount's root when the mount lies inside that folder,
 * which is Tack's own, or undefined for a mount configured elsewhere, whose folder Tack leaves alone.
 */
export const tackIgnorePathOf = (mount: Pick<MountLink, "destinationPath" | "root">) => {
  const folder = path.join(mount.root, ".tack");
  return isStrictlyInside(folder, mount.destinationPath)
    ? path.join(folder, ".gitignore")
    : undefined;
};

/** Computes the one canonical raw target for a mount. */
export const mountRelativeTarget = (
  evidence: Pick<MountLink, "destinationPath" | "sourceDirectoryPath">,
): string => path.relative(path.dirname(evidence.destinationPath), evidence.sourceDirectoryPath);

/** Adds the owner and the link text only at the public report boundary. */
export const reportMountLink = (evidence: MountLink) => ({
  owner: ownerOf(evidence),
  ...evidence,
  relativeTarget: mountRelativeTarget(evidence),
});

/** Keeps only durable ownership evidence from a public action. */
export const storedMountLink = (evidence: MountLink): MountLink => ({
  projectName: evidence.projectName,
  root: evidence.root,
  resource: evidence.resource,
  destinationPath: evidence.destinationPath,
  sourceDirectoryPath: evidence.sourceDirectoryPath,
});

/** Records the evidence of a mount in the one link ledger, owned by the owner of its kind. */
export const mountLink = (evidence: MountLink): LinkEvidence => ({
  destinationPath: evidence.destinationPath,
  sourceDirectoryPath: evidence.sourceDirectoryPath,
  resource: evidence.resource,
  target: {
    _tag: "project-root",
    canonicalPath: evidence.root,
    projectName: evidence.projectName,
  },
  delivery: { _tag: "mount" },
  owner: ownerOf(evidence),
});

/** The mount evidence a link holds, or absence for a link of another delivery kind. */
export const managedMountEvidence = (link: LinkEvidence): MountLink | undefined =>
  link.delivery._tag === "mount" && isMounted(link.resource) && link.target._tag === "project-root"
    ? {
        projectName: link.target.projectName,
        root: link.target.canonicalPath,
        resource: {
          kind: link.resource.kind,
          sourceRegistrationId: link.resource.sourceRegistrationId,
          name: link.resource.name,
        },
        destinationPath: link.destinationPath,
        sourceDirectoryPath: link.sourceDirectoryPath,
      }
    : undefined;

/** The mounts Tack still manages, in record order. */
export const managedMountsOf = (records: ReadonlyArray<LinkRecord>): MountLink[] =>
  records.flatMap((record) => {
    const evidence = record.pendingOnly === true ? undefined : managedMountEvidence(record);
    return evidence === undefined ? [] : [evidence];
  });

/** A mount as a command reports it: with its owner and its derived link text. */
const ReportedMountLinkSchema = Schema.Struct({
  owner: ExtensionIdSchema,
  ...MountLinkSchema.fields,
  relativeTarget: Schema.String,
}).check(
  Schema.makeFilter((entry) =>
    Schema.is(MountLinkSchema)(entry) &&
    path.isAbsolute(entry.relativeTarget) === false &&
    path.resolve(path.dirname(entry.destinationPath), entry.relativeTarget) ===
      entry.sourceDirectoryPath
      ? []
      : [
          "A mount must keep its destination inside its root and its relative target must resolve to the recorded source.",
        ],
  ),
);
export type ReportedMountLink = typeof ReportedMountLinkSchema.Type;

/** One mount whose removal is owed, with why and how its last attempt ended. */
const MountPendingRemovalSchema = Schema.Struct({
  cause: PendingRemovalCauseSchema,
  /** The mount's destination, as a harness link's owed removal names it. */
  destinationPath: CanonicalPathSchema,
  evidence: ReportedMountLinkSchema,
  lastResult: Schema.optionalKey(PendingRemovalLastResultSchema),
});
export type MountPendingRemoval = typeof MountPendingRemovalSchema.Type;

/** An owed removal of either delivery kind: a harness link's, or a mount's with its owner. */
const OwedRemovalSchema = Schema.Union([ReportedPendingRemovalSchema, MountPendingRemovalSchema]);
export type OwedRemoval = typeof OwedRemovalSchema.Type;

/**
 * The removals a command reports as still owed, of every delivery kind and owner, in one list:
 * unique by destination, in code-unit order.
 */
export const OwedRemovalsSchema = Schema.Array(OwedRemovalSchema).check(
  sortedUnique((item) => item.destinationPath, {
    duplicate: "Pending removals must be unique by destination path.",
    unordered: "Pending removals must use canonical code-unit ordering.",
  }),
);

/** Whether an owed removal is a mount's, narrowing it from a harness link's. */
export const isMountRemoval = (removal: OwedRemoval): removal is MountPendingRemoval =>
  "owner" in removal.evidence;

/** The one list of owed removals split by delivery kind, each part in the list's order. */
export const splitOwedRemovals = (removals: ReadonlyArray<OwedRemoval>) => ({
  harness: removals.flatMap((removal) => (isMountRemoval(removal) ? [] : [removal])),
  mounts: removals.filter(isMountRemoval),
});

/** Harness-link and mount removals merged into the one canonical list. */
export const owedRemovalsOf = (
  harness: ReadonlyArray<OwedRemoval>,
  mounts: ReadonlyArray<OwedRemoval>,
): OwedRemoval[] =>
  [...harness, ...mounts].sort((left, right) =>
    compareCodeUnits(left.destinationPath, right.destinationPath),
  );

/** The mount removals the link records owe, in canonical destination order, as every report requires. */
export const mountPendingRemovalsOf = (records: ReadonlyArray<LinkRecord>): MountPendingRemoval[] =>
  records
    .flatMap((record) => {
      const evidence = managedMountEvidence(record);
      return record.removal === undefined || evidence === undefined
        ? []
        : [
            {
              ...record.removal,
              destinationPath: evidence.destinationPath,
              evidence: reportMountLink(evidence),
            },
          ];
    })
    .sort((left, right) => compareCodeUnits(left.destinationPath, right.destinationPath));

/**
 * The stable reason a planned mount cannot proceed. Each code names one cause, so a program can
 * tell them apart without reading the message.
 */
export const MountConflictCodeSchema = Schema.Literals([
  "docs-destination-escape",
  "docs-root-moved",
  "docs-parent-not-directory",
  "docs-parent-redirected",
  "docs-parent-unreadable",
  "docs-destination-modified",
  "docs-destination-occupied",
]);
export type MountConflictCode = typeof MountConflictCodeSchema.Type;

/** A planned mount that cannot proceed, with the stable reason. */
const MountConflictSchema = Schema.Struct({
  action: Schema.Literal("conflict"),
  evidence: ReportedMountLinkSchema,
  code: MountConflictCodeSchema,
  message: Schema.String,
});

/** One mount action, shared by reconciliation and lifecycle reporting. */
const MountActionSchema = Schema.Union([
  Schema.Struct({
    action: Schema.Literals(["create", "remove", "keep"]),
    evidence: ReportedMountLinkSchema,
  }),
  MountConflictSchema,
]);
export type MountAction = typeof MountActionSchema.Type;

/**
 * The mounts a removal plan names, each as the removal Tack is authorized to make or as the
 * conflict apply would refuse: unique by destination.
 */
export const MountRemovalActionsSchema = Schema.Array(
  Schema.Union([
    Schema.Struct({ action: Schema.Literal("remove"), evidence: ReportedMountLinkSchema }),
    MountConflictSchema,
  ]),
).check(
  Schema.makeFilter((actions) =>
    new Set(actions.map((action) => action.evidence.destinationPath)).size === actions.length
      ? []
      : ["Mount destinations must be unique."],
  ),
);
export type MountRemovalAction = (typeof MountRemovalActionsSchema.Type)[number];

/** A resource and, when known, the destination affected by an issue the mount's owner reports. */
const MountIssueSchema = Schema.Struct({
  code: Schema.String,
  message: Schema.String,
  subject: Schema.Struct({
    resource: Schema.optionalKey(
      Schema.Struct({ sourceRegistrationId: SourceRegistrationIdSchema, name: SkillNameSchema }),
    ),
    destinationPath: Schema.optionalKey(CanonicalPathSchema),
    projectName: Schema.optionalKey(ProjectNameSchema),
  }),
});

/** The proposed mount work of one owner, including unavailable resources and known conflicts. */
export const MountPlanSchema = Schema.Struct({
  actions: Schema.Array(MountActionSchema),
  complete: Schema.Boolean,
  issues: Schema.Array(MountIssueSchema),
  /** The `.tack/.gitignore` files that are absent and that apply writes beside the wanted mounts. */
  ignoreFiles: Schema.optionalKey(Schema.Array(CanonicalPathSchema)),
  kind: Schema.Literal("mount-plan"),
  owner: ExtensionIdSchema,
});
export type MountPlan = typeof MountPlanSchema.Type;

/** The outcome for one proposed mount action, in its plan position. */
export const MountOutcomeSchema = Schema.Union([
  Schema.TaggedStruct("applied", { action: MountActionSchema }),
  Schema.TaggedStruct("blocked", {
    action: MountActionSchema,
    code: MountConflictCodeSchema,
    message: Schema.String,
  }),
  Schema.TaggedStruct("failed", {
    action: MountActionSchema,
    code: Schema.String,
    message: Schema.String,
  }),
  Schema.TaggedStruct("skipped", {
    action: MountActionSchema,
    reason: Schema.Literal("recovery-pending"),
  }),
]);
export type MountOutcome = typeof MountOutcomeSchema.Type;

/** The result of applying one mount plan, with one outcome for every planned action. */
export const MountApplicationSchema = Schema.Struct({
  actions: Schema.Array(MountOutcomeSchema),
  complete: Schema.Boolean,
  issues: Schema.Array(MountIssueSchema),
  /** The `.tack/.gitignore` files this apply wrote. */
  ignoreFiles: Schema.optionalKey(Schema.Array(CanonicalPathSchema)),
  kind: Schema.Literal("mount-application"),
  owner: ExtensionIdSchema,
});
export type MountApplication = typeof MountApplicationSchema.Type;
