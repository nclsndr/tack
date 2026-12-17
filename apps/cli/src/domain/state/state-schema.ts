import { ExtensionIdSchema, MachineSlicesSchema, ProjectSlicesSchema } from "@tackup/definitions";
import { Result, Schema } from "effect";
import { ProfileApplicationSchema } from "./profile-application-schema.ts";
import { ChoiceDecisionSchema, choiceNamespaceIdentity } from "../choices/choice-schema.ts";
import { ProfileLayersSchema } from "../choices/profile-layer-schema.ts";
import { ProjectPathSchema, ProjectRecordSchema } from "../projects/project-schema.ts";
import { SelectableAddressSchema } from "../sources/catalog-schema.ts";
import { SourceRegistrationSchema } from "../sources/source-schema.ts";
import { AdapterIdSchema, EnabledAdaptersSchema } from "../adapters/adapter-schema.ts";
import { sharedHookAdapters } from "../adapters/adapter.ts";
import {
  LinkEvidenceSchema,
  LinkRecordsSchema,
  physicalDestinationIdentity,
} from "../links/link-record-schema.ts";
import { resourceAddressIdentity } from "../sources/catalog-schema.ts";
import { stateFormat } from "./state-format.ts";
import { SettingsEntryRecordsSchema } from "../settings-entries/record-schema.ts";
import { sortedUnique } from "../identity/ordering.ts";
import { GuidanceOwnersSchema } from "../generated/guidance-skill.ts";

// Project intent has the same nesting as the persisted document.

const StoredChoiceSchema = Schema.Struct({
  address: SelectableAddressSchema,
  decision: ChoiceDecisionSchema,
});

const ChoicesSchema = Schema.Array(StoredChoiceSchema).check(
  Schema.makeFilter((choices) =>
    new Set(choices.map((choice) => resourceAddressIdentity(choice.address))).size ===
    choices.length
      ? []
      : ["Resource choices must be unique within each namespace."],
  ),
);

/**
 * The adapters whose project hooks a project turned on, sorted and unique: each is an adapter with a
 * shared hook file, such as Codex's `.codex/hooks.json`.
 */
const ProjectHookAdaptersSchema = Schema.Array(AdapterIdSchema)
  .check(
    sortedUnique((adapter) => adapter, {
      duplicate: "Project hooks must name each adapter once.",
      unordered: "Project hooks must use canonical code-unit ordering.",
    }),
  )
  .check(
    Schema.makeFilter((adapters) =>
      adapters.every((adapter) => sharedHookAdapters.includes(adapter))
        ? []
        : ["Project hooks must name adapters with a shared hook file."],
    ),
  );

const ProjectSchema = Schema.Struct({
  ...ProjectRecordSchema.fields,
  removingRoots: Schema.Array(ProjectPathSchema),
  choices: Schema.optionalKey(ChoicesSchema),
  /** The declared profiles the operator enabled for this project. */
  profileLayers: Schema.optionalKey(ProfileLayersSchema),
  /** The parts of the extensions' state slices that belong to this project, such as docs settings. */
  extensions: Schema.optionalKey(ProjectSlicesSchema),
  /** The adapters whose project hooks the operator turned on: they go to the shared hook file. */
  projectHookAdapters: Schema.optionalKey(ProjectHookAdaptersSchema),
}).check(
  Schema.makeFilter((project) => {
    // The published record omits an empty handoff collection; the runtime always holds one.
    const { removingRoots, ...record } = project;
    const result = Schema.decodeUnknownResult(ProjectRecordSchema)(
      removingRoots.length === 0 ? record : { ...record, removingRoots },
    );
    return Result.isFailure(result) ? [result.failure.message] : [];
  }),
);

const SourceRegistrationsSchema = Schema.Array(SourceRegistrationSchema).check(
  Schema.makeFilter((registrations) => [
    ...(new Set(registrations.map((registration) => registration.id)).size === registrations.length
      ? []
      : ["Skill-source registration identities must be unique."]),
    ...(new Set(registrations.map((registration) => registration.canonicalPath)).size ===
    registrations.length
      ? []
      : ["Skill-source canonical paths must be unique."]),
  ]),
);

const ProjectRegistrationsSchema = Schema.Array(ProjectSchema).check(
  Schema.makeFilter((projects) => {
    const projectNames = projects.map((project) => project.name);
    const roots = projects.flatMap((project) => [...project.roots, ...project.removingRoots]);

    return [
      ...(new Set(projectNames).size === projectNames.length
        ? []
        : ["Project namespace names must be unique."]),
      ...(new Set(roots).size === roots.length
        ? []
        : ["Each canonical project root must have one owner."]),
    ];
  }),
);

/**
 * One prepared link action. Recovery stores only what it observes after a crash, independent of
 * the public action plan: the evidence for the link, and for a replacement the evidence it replaces.
 */
const JournalEntrySchema = Schema.Union([
  Schema.TaggedStruct("create", { link: LinkEvidenceSchema }),
  Schema.TaggedStruct("replace", { link: LinkEvidenceSchema, previous: LinkEvidenceSchema }),
  Schema.TaggedStruct("remove", { link: LinkEvidenceSchema }),
]);

/** One prepared state action. */
export type JournalEntry = typeof JournalEntrySchema.Type;

/**
 * The prepared actions of an apply. A document with nothing prepared has no journal, so a present
 * journal is never empty, and each destination appears at most once.
 */
const JournalSchema = Schema.Array(JournalEntrySchema).check(
  Schema.makeFilter((entries) => {
    const destinations = entries.map((entry) =>
      physicalDestinationIdentity(entry.link.destinationPath),
    );
    return [
      ...(entries.length > 0 ? [] : ["A document with nothing prepared has no journal."]),
      ...(new Set(destinations).size === destinations.length
        ? []
        : ["Each destination appears at most once in the journal."]),
    ];
  }),
);

/**
 * The central validated feature-data contract for Tack state. Every collection is always present,
 * except the journal that exists only while an action is prepared. Every link destination, harness
 * link or docs mount, has exactly one link record.
 */
/** The extensions enabled on this machine, sorted and unique; absent means none. */
const EnabledExtensionsSchema = Schema.Array(ExtensionIdSchema).check(
  sortedUnique((extension) => extension, {
    duplicate: "Enabled extensions must be unique.",
    unordered: "Enabled extensions must use canonical code-unit ordering.",
  }),
);

const StateDataSchema = Schema.Struct({
  enabledAdapters: EnabledAdaptersSchema,
  enabledExtensions: Schema.optionalKey(EnabledExtensionsSchema),
  /** The machine-wide parts of the extensions' state slices, kept whatever the switches. */
  extensions: Schema.optionalKey(MachineSlicesSchema),
  userChoices: ChoicesSchema,
  /** The declared profiles the operator enabled for the user. */
  userProfileLayers: Schema.optionalKey(ProfileLayersSchema),
  links: LinkRecordsSchema,
  /**
   * The entries Tack wrote into harness settings files, such as a hook's matcher groups in Claude
   * Code's settings; absent while it owns none, so a state without them stays readable by a Tack
   * that predates them.
   */
  settingsEntries: Schema.optionalKey(SettingsEntryRecordsSchema),
  /**
   * The source of each guidance skill a sync planned, kept while a link record or a pick names the
   * skill; absent while there is none, so a state without it stays readable by a Tack that
   * predates it. A record written before it names no source.
   */
  guidanceOwners: Schema.optionalKey(GuidanceOwnersSchema),
  journal: Schema.optionalKey(JournalSchema),
  projects: ProjectRegistrationsSchema,
  sources: SourceRegistrationsSchema,
  profileApplications: Schema.optionalKey(Schema.Array(ProfileApplicationSchema)),
});

/**
 * Validates the runtime model. State-file documents use PersistableStateSchema in state-codec.ts,
 * which adds the cross-collection ownership checks to this schema.
 */
export const StateSchema = Schema.Struct({
  format: Schema.Literal(stateFormat),
  data: StateDataSchema,
}).check(
  Schema.makeFilter((state) => {
    const applications = state.data.profileApplications;
    return applications === undefined ||
      new Set(applications.map((entry) => choiceNamespaceIdentity(entry.namespace))).size ===
        applications.length
      ? []
      : ["Only one fixed application may own a context."];
  }),
);

/** State consumed by feature workflows and checkpoint callbacks. */
export type State = typeof StateSchema.Type;

/** One registered project as the runtime model holds it, with its intent and handoff roots. */
export type StateProject = State["data"]["projects"][number];

/** A state with every collection present and nothing recorded in it. */
export const emptyState = (): State => ({
  data: {
    enabledAdapters: [],
    sources: [],
    projects: [],
    userChoices: [],
    links: [],
  },
  format: stateFormat,
});
