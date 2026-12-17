import { Effect, FileSystem, Path, Schema } from "effect";
import { NamespaceSchema, choiceIdentity } from "../../domain/choices/choice-schema.ts";
import {
  DroppedDocsAttachmentSchema,
  DroppedPickSchema,
  DroppedProfileLayerSchema,
  projectDocsAttachments,
  projectPicks,
  type DroppedPick,
} from "../../domain/reconciliation/dropped-intent-schema.ts";
import {
  RemovalPlanSchema,
  RemovalResultSchema,
} from "../../domain/reconciliation/removal-schema.ts";
import {
  ResourceAddressSchema,
  resourceAddressIdentity,
} from "../../domain/sources/catalog-schema.ts";
import type { DeclaredSourceInspection } from "../../domain/sources/source-inspection.ts";
import { CanonicalPathSchema } from "../../domain/identity/identity-schema.ts";
import {
  allChoices,
  allProfileLayers,
  profileLayersOf,
  withProfileLayers,
} from "../../domain/state/state-intent.ts";
import type { State, StateProject } from "../../domain/state/state-schema.ts";
import type { StateCheckpointWriter, StateOptions } from "../../services/state-store.ts";
import { applyRemovalWithWriter } from "./removal-apply.ts";
import { planRemoval } from "./removal-plan.ts";
import type { CommandSnapshot } from "../snapshot/command-snapshot.ts";
import { previewOrApply } from "../writer/recovered-writer.ts";
import { resolveSourceReference } from "../sources/source-reference.ts";
import {
  SourceRegistrationIdSchema,
  builtinSourceNames,
  compareCodeUnits,
} from "@tackup/definitions";
import {
  KeptHookEntriesSchema,
  keptHookEntries,
} from "../../domain/settings-entries/record-schema.ts";
import {
  guidanceSkillName,
  guidanceSkillNames,
  guidanceSkillOf,
  guidanceSkillSuffix,
} from "../../domain/generated/guidance-skill.ts";
import {
  generatedSkillAddress,
  generatedSkillRegistrationId,
} from "../../domain/generated/generated-skill.ts";
import {
  namesSourceFolder,
  userResourcesSkillName,
} from "../../domain/generated/user-resources-skill.ts";
import { managedLinksOf } from "../../domain/links/link-record-schema.ts";

/** The registered source a removal names, as the operator knows it. */
const RemovedSourceSchema = Schema.Struct({
  id: SourceRegistrationIdSchema,
  canonicalPath: CanonicalPathSchema,
  /** Absent when the source has no usable label, such as a source that is gone. */
  label: Schema.optionalKey(Schema.String),
});

/**
 * A fixed profile application that depends on the removed source. One of a profile the source
 * declares is `dropped`, which returns its namespace to daily selection on its next sync; one that
 * only holds members of the source is kept and reports those members as `unresolved`.
 */
const AffectedProfileApplicationSchema = Schema.Struct({
  namespace: NamespaceSchema,
  profileName: Schema.String,
  sourceRegistrationId: SourceRegistrationIdSchema,
  outcome: Schema.Literals(["dropped", "unresolved"]),
  /** Every retained member of a dropped application; the source's members of an unresolved one. */
  members: Schema.Array(ResourceAddressSchema),
});

/** A registered source that refers to the removed source and is left with a dangling reference. */
const DependantSourceSchema = Schema.Struct({
  sourceRegistrationId: SourceRegistrationIdSchema,
  label: Schema.optionalKey(Schema.String),
  /** `depends-on` names the source's label; `bundle-binding` binds a bundle label to its ID. */
  reason: Schema.Literals(["depends-on", "bundle-binding"]),
});

/** What removing one source deletes and affects, with the cleanup of its links and docs mounts. */
export const SourceRemovalPlanSchema = Schema.Struct({
  kind: Schema.Literal("source-removal-plan"),
  version: Schema.Literal(1),
  source: RemovedSourceSchema,
  removal: RemovalPlanSchema,
  picks: Schema.Array(DroppedPickSchema),
  docsAttachments: Schema.Array(DroppedDocsAttachmentSchema),
  profileApplications: Schema.Array(AffectedProfileApplicationSchema),
  /** The layers of the profiles the source declares, which go with it. */
  profileLayers: Schema.Array(DroppedProfileLayerSchema),
  /** The layers of other sources that bring resources of this source, which stay incomplete. */
  incompleteLayers: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        ...DroppedProfileLayerSchema.fields,
        members: Schema.Array(ResourceAddressSchema),
      }),
    ),
  ),
  dependants: Schema.Array(DependantSourceSchema),
  /**
   * The source's hooks whose settings entries stay in each settings file, running, until the next
   * sync of every target removes them; absent when there is none.
   */
  hookEntriesKept: Schema.optionalKey(KeptHookEntriesSchema),
  /**
   * The excludes of a guidance skill whose source Tack cannot tell, which stay: a sync recorded no
   * source for it, and no source present reads with it now. Absent when there is none.
   */
  excludesKept: Schema.optionalKey(Schema.Array(DroppedPickSchema)),
  /**
   * Present when the user's resources skill lists the source until the next user sync: it is
   * linked for the user, and a skill or agent of the source is linked for the user or the skill as
   * written names the source's folder, whether Tack can read the source or not.
   */
  listedForUser: Schema.optionalKey(Schema.Literal(true)),
});

/** The outcome of applying one source removal plan. */
export const SourceRemovalResultSchema = Schema.Struct({
  kind: Schema.Literal("source-removal-application"),
  version: Schema.Literal(1),
  source: RemovedSourceSchema,
  removal: RemovalResultSchema,
});

/** A validated source removal plan. */
export type SourceRemovalPlan = typeof SourceRemovalPlanSchema.Type;

/** Refuses a source that `source remove` cannot remove: the built-in one or a bundle-provided one. */
export class SourceRemovalError extends Schema.TaggedError<SourceRemovalError>()(
  "SourceRemovalError",
  {
    code: Schema.Literals(["source-builtin", "source-bundle-provided"]),
    message: Schema.String,
  },
) {}

const refuse = (code: SourceRemovalError["code"], message: string) =>
  Effect.fail(new SourceRemovalError({ code, message }));

/**
 * Resolves a source, by its label, registration ID or folder, to exactly one removable inspection. A source that is
 * gone has no label, so only its registration ID names it.
 */
const resolveRemovedSource = Effect.fnUntraced(function* (
  inspections: ReadonlyArray<DeclaredSourceInspection>,
  reference: string,
) {
  const only = yield* resolveSourceReference(inspections, reference);
  if (only.origin === "builtin")
    return yield* refuse(
      "source-builtin",
      "The built-in source ships with Tack and cannot be removed.",
    );
  if (only.registration.bundle !== undefined)
    return yield* refuse(
      "source-bundle-provided",
      "A bundle-provided source keeps verified content under the state directory, and source remove does not remove it.",
    );
  return only;
});

const fromSource = (id: string) => (address: { readonly sourceRegistrationId: string }) =>
  address.sourceRegistrationId === id;

type NamedAddress = { readonly sourceRegistrationId: string; readonly name: string };

/** Whether an address is one of the generated skills `skills` names. */
const generatedOneOf = (skills: ReadonlyArray<string>) => (address: NamedAddress) =>
  address.sourceRegistrationId === generatedSkillRegistrationId && skills.includes(address.name);

/** Whether an address is one of the source's resources or one of the generated skills `skills` names. */
const goesWith = (id: string, skills: ReadonlyArray<string>) => (address: NamedAddress) =>
  fromSource(id)(address) || generatedOneOf(skills)(address);

/** The names of the guidance skills among `addresses`, sorted and unique. */
const namedGuidanceSkills = (addresses: ReadonlyArray<NamedAddress>) =>
  [
    ...new Set(
      addresses.flatMap((address) =>
        address.sourceRegistrationId === generatedSkillRegistrationId &&
        address.name.endsWith(guidanceSkillSuffix)
          ? [address.name]
          : [],
      ),
    ),
  ].sort(compareCodeUnits);

/**
 * The guidance skills that go with the removed source, by name: `links`, whose links go, and
 * `excludes`, whose excludes go; and `unknown`, the excluded ones whose source Tack cannot tell.
 *
 * A link record or a pick names a guidance skill, never its source, and the source may no longer
 * read as it did when its guidance skill was linked: its folder gone, its `tack.yaml` broken, its
 * label renamed or its guidance deleted. So each sync records the source of each guidance skill it
 * plans, and each recorded for the removed source goes with it, as does the one it reads with now.
 * A name recorded before Tack kept that record has no recorded source: its links go when no other
 * source could have it, neither a registered one, whose label is unknown while it cannot be read,
 * nor a built-in one, an extension's whether it is on or off. Its excludes stay, since an exclude
 * is the operator's intent; one that no source present reads with now is `unknown`.
 */
const guidanceOfRemoved = (
  state: State,
  inspections: ReadonlyArray<DeclaredSourceInspection>,
  removed: DeclaredSourceInspection,
) => {
  const id = removed.registration.id;
  const recorded = new Map(
    (state.data.guidanceOwners ?? []).map((owner) => [owner.name, owner.sourceRegistrationId]),
  );
  const own = guidanceSkillOf(removed)?.name;
  const others = inspections.filter((inspection) => inspection.registration.id !== id);
  const builtin = builtinSourceNames.map(guidanceSkillName);
  const heldNow = new Set([...builtin, ...guidanceSkillNames(others)]);
  const couldHold = (name: string) =>
    builtin.includes(name) ||
    others.some(({ label }) => label === undefined || guidanceSkillName(label) === name);
  const isOwn = (name: string) => {
    const owner = recorded.get(name);
    return owner === undefined ? name === own : owner === id;
  };
  const excluded = namedGuidanceSkills(
    allChoices(state).flatMap((choice) => (choice.decision === "exclude" ? [choice.address] : [])),
  );
  return {
    links: namedGuidanceSkills(state.data.links.map((record) => record.resource)).filter(
      (name) => isOwn(name) || (recorded.has(name) === false && couldHold(name) === false),
    ),
    excludes: excluded.filter(isOwn),
    unknown: excluded.filter(
      (name) => recorded.has(name) === false && name !== own && heldNow.has(name) === false,
    ),
  };
};

/**
 * Every pick that goes with the source, which `goes` picks out: of its resources, and each exclude
 * of one of its guidance skills. The user namespace's first, then each project's.
 */
const sourcePicks = (
  state: State,
  goes: (address: DroppedPick["address"]) => boolean,
): ReadonlyArray<DroppedPick> => [
  ...state.data.userChoices
    .filter((choice) => goes(choice.address))
    .map((choice): DroppedPick => ({ ...choice, namespace: { _tag: "user" } })),
  ...state.data.projects.flatMap((project) => projectPicks(project, (pick) => goes(pick.address))),
];

const affectedApplications = (state: State, id: string) =>
  (state.data.profileApplications ?? []).flatMap((application) => {
    const dropped = application.sourceRegistrationId === id;
    const members = dropped
      ? application.inventory
      : application.inventory.filter((address) => fromSource(id)(address));
    return dropped || members.length > 0
      ? [
          {
            namespace: application.namespace,
            profileName: application.profileName,
            sourceRegistrationId: application.sourceRegistrationId,
            outcome: dropped ? ("dropped" as const) : ("unresolved" as const),
            members,
          },
        ]
      : [];
  });

const dependantsOf = (
  inspections: ReadonlyArray<DeclaredSourceInspection>,
  removed: DeclaredSourceInspection,
) =>
  inspections.flatMap((inspection) => {
    if (inspection.registration.id === removed.registration.id) return [];
    const label = inspection.label === undefined ? {} : { label: inspection.label };
    const id = inspection.registration.id;
    return [
      ...(removed.label !== undefined && (inspection.dependsOn ?? []).includes(removed.label)
        ? [{ sourceRegistrationId: id, ...label, reason: "depends-on" as const }]
        : []),
      ...(Object.values(inspection.registration.bundle?.bindings ?? {}).includes(
        removed.registration.id,
      )
        ? [{ sourceRegistrationId: id, ...label, reason: "bundle-binding" as const }]
        : []),
    ];
  });

const removedSource = (inspection: DeclaredSourceInspection) => ({
  id: inspection.registration.id,
  canonicalPath: inspection.registration.canonicalPath,
  ...(inspection.label === undefined ? {} : { label: inspection.label }),
});

/**
 * Whether the user's resources skill lists the source until the next user sync: it is linked for
 * the user, and the source has a skill or agent linked for the user or the skill as written names
 * its folder. It is read from the records and the skill, not from the source's health: a source
 * whose folder is gone or whose `tack.yaml` broke stays listed as it was written.
 */
const listedInUserResources = Effect.fnUntraced(function* (
  state: State,
  inspection: DeclaredSourceInspection,
) {
  const id = inspection.registration.id;
  const userLinks = managedLinksOf(state.data.links).filter(({ target }) => target._tag === "user");
  const userResources = resourceAddressIdentity(generatedSkillAddress(userResourcesSkillName));
  const skill = userLinks.find(({ address }) => resourceAddressIdentity(address) === userResources);
  if (skill === undefined) return false;
  if (userLinks.some(({ address }) => fromSource(id)(address))) return true;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* fileSystem.readFileString(path.join(skill.sourceDirectoryPath, "SKILL.md")).pipe(
    Effect.map((text) => namesSourceFolder(text, inspection.registration.canonicalPath)),
    Effect.orElseSucceed(() => false),
  );
});

const planFromSnapshot = Effect.fnUntraced(function* (
  snapshot: CommandSnapshot,
  reference: string,
) {
  const { state } = snapshot;
  const inspections = yield* snapshot.sourceInspections;
  const inspection = yield* resolveRemovedSource(inspections, reference);
  const id = inspection.registration.id;
  const guidance = guidanceOfRemoved(state, inspections, inspection);
  const removal = yield* planRemoval(state, {
    cause: "clean",
    scope: {
      _tag: "source",
      sourceRegistrationId: id,
      ...(guidance.links.length === 0 ? {} : { generatedSkills: guidance.links }),
    },
  });
  const excludesKept = sourcePicks(state, generatedOneOf(guidance.unknown));
  const listedForUser = yield* listedInUserResources(state, inspection);
  const hookEntriesKept = keptHookEntries(
    state.data.settingsEntries ?? [],
    (record) => record.resource.sourceRegistrationId === id,
  );
  const incompleteLayers = (yield* snapshot.profileLayers).flatMap(
    ({ namespace, sourceRegistrationId, profileName, members }) => {
      const lost = members.filter(fromSource(id));
      return sourceRegistrationId === id || lost.length === 0
        ? []
        : [{ namespace, sourceRegistrationId, profileName, members: lost }];
    },
  );
  return {
    kind: "source-removal-plan",
    version: 1,
    source: removedSource(inspection),
    removal,
    picks: sourcePicks(state, goesWith(id, guidance.excludes)),
    docsAttachments: state.data.projects.flatMap((project) =>
      projectDocsAttachments(project, fromSource(id)),
    ),
    profileApplications: affectedApplications(state, id),
    profileLayers: allProfileLayers(state).filter(fromSource(id)),
    ...(incompleteLayers.length === 0 ? {} : { incompleteLayers }),
    dependants: dependantsOf(inspections, inspection),
    ...(hookEntriesKept.length === 0 ? {} : { hookEntriesKept }),
    ...(excludesKept.length === 0 ? {} : { excludesKept }),
    ...(listedForUser === true ? { listedForUser } : {}),
  } satisfies SourceRemovalPlan;
});

const withoutSourceIntent = (
  project: StateProject,
  id: string,
  dropped: ReadonlySet<string>,
): StateProject => ({
  ...project,
  ...(project.choices === undefined
    ? {}
    : {
        choices: projectPicks(project)
          .filter((pick) => dropped.has(choiceIdentity(pick)) === false)
          .map(({ address, decision }) => ({ address, decision })),
      }),
  ...(project.extensions?.docs === undefined
    ? {}
    : {
        extensions: {
          ...project.extensions,
          docs: {
            ...project.extensions.docs,
            attachments: project.extensions.docs.attachments.filter(
              (attachment) => fromSource(id)(attachment) === false,
            ),
          },
        },
      }),
});

/**
 * Forgets one source registration and the intent that names it: the picks its plan drops in every
 * namespace, its docs attachments, and the layers and fixed applications of the profiles it
 * declares. Link evidence alone authorizes any cleanup still owed, so nothing waits for that
 * cleanup to settle.
 */
const withoutSource = (
  current: State,
  plan: Pick<SourceRemovalPlan, "source" | "picks">,
): State => {
  const id = plan.source.id;
  const dropped = new Set(plan.picks.map(choiceIdentity));
  const state = allProfileLayers(current)
    .filter(fromSource(id))
    .reduce(
      (kept, { namespace }) =>
        withProfileLayers(
          kept,
          namespace,
          profileLayersOf(kept, namespace).filter((layer) => fromSource(id)(layer) === false),
        ),
      current,
    );
  const { profileApplications: applications, guidanceOwners, ...data } = state.data;
  const owners = (guidanceOwners ?? []).filter((owner) => owner.sourceRegistrationId !== id);
  return {
    ...state,
    data: {
      ...data,
      ...(owners.length === 0 ? {} : { guidanceOwners: owners }),
      sources: state.data.sources.filter((source) => source.id !== id),
      userChoices: state.data.userChoices.filter(
        (choice) =>
          dropped.has(choiceIdentity({ ...choice, namespace: { _tag: "user" } })) === false,
      ),
      projects: state.data.projects.map((project) => withoutSourceIntent(project, id, dropped)),
      ...(applications === undefined
        ? {}
        : {
            profileApplications: applications.filter(
              (application) => application.sourceRegistrationId !== id,
            ),
          }),
    },
  };
};

const applyPlan = Effect.fnUntraced(function* (
  writer: StateCheckpointWriter,
  plan: SourceRemovalPlan,
) {
  const removal = yield* applyRemovalWithWriter(writer, plan.removal, (state) =>
    withoutSource(state, plan),
  );
  return {
    kind: "source-removal-application",
    version: 1,
    source: plan.source,
    removal,
  } satisfies typeof SourceRemovalResultSchema.Type;
});

/**
 * Plans or applies the removal of one registered source, named by its label, registration ID or folder:
 * every link and docs mount Tack made for its resources and every link of its guidance skill, in
 * every project and at user level, and then its registration and the intent that names it. The
 * source directory is never touched.
 */
export const removeSource = Effect.fn("removal.removeSource")(function* (
  stateOptions: StateOptions,
  reference: string,
  options: { readonly apply: boolean },
) {
  return yield* previewOrApply(stateOptions, {
    apply: options.apply,
    plan: (snapshot) => planFromSnapshot(snapshot, reference),
    applyPlan,
  });
});
