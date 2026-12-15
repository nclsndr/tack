import { Effect, Predicate, Schema } from "effect";
import type { ProfileLayer } from "../choices/profile-layer-schema.ts";
import { docsResourceIdentity } from "../docs/docs-schema.ts";
import { resourceAddressIdentity } from "../sources/catalog-schema.ts";
import {
  linkEvidenceEqual,
  physicalDestinationIdentity,
  type LinkRecord,
} from "../links/link-record-schema.ts";
import { compareCodeUnits } from "@tackup/definitions";
import { settingsEntryRecordIdentity } from "../settings-entries/record-schema.ts";
import { StateSchema, type State } from "./state-schema.ts";

const byKey = <A>(values: ReadonlyArray<A>, key: (value: A) => string): A[] =>
  [...values].sort((left, right) => compareCodeUnits(key(left), key(right)));

const strict = { onExcessProperty: "error" } as const;

/** Cross-collection invariants that the per-collection schemas cannot express. */
const ownershipIssues = (state: State): string[] => {
  const journal = state.data.journal;
  if (journal === undefined) return [];
  const retained = new Map<string, LinkRecord>(
    state.data.links.map((record) => [physicalDestinationIdentity(record.destinationPath), record]),
  );
  const issues: string[] = [];
  for (const entry of journal) {
    const record = retained.get(physicalDestinationIdentity(entry.link.destinationPath));
    if (record === undefined || linkEvidenceEqual(record, entry.link)) continue;
    // A replacement may retain its old managed evidence before the new create settles, but only
    // while no removal is owed for it.
    if (
      entry._tag === "replace" &&
      record.removal === undefined &&
      linkEvidenceEqual(record, entry.previous)
    )
      continue;
    issues.push("Prepared links must agree with retained ownership or exact replacement evidence.");
  }
  return issues;
};

/** The runtime model a checkpoint may persist: the feature schema plus cross-collection ownership. */
const PersistableStateSchema = StateSchema.check(
  Schema.makeFilter((state) => ownershipIssues(state)),
);

/** Validates a state document against its supported format schema, refusing unknown fields. */
const validatePersistableState = Schema.decodeUnknownEffect(PersistableStateSchema, strict);

const lenient = { onExcessProperty: "ignore" } as const;

/** Validates a state document like {@link decodeState}, but skips fields the schema does not name. */
const validateKnownFields = Schema.decodeUnknownEffect(PersistableStateSchema, lenient);

/** Whether a document holds a field that an earlier release wrote in this format: project docs. */
const holdsEarlierFields = Schema.is(
  Schema.Struct({
    data: Schema.Struct({
      projects: Schema.Array(Schema.Unknown).check(
        Schema.makeFilter((projects) =>
          projects.some((project) => Predicate.hasProperty(project, "docs")),
        ),
      ),
    }),
  }),
);

/**
 * Whether a newer release most likely wrote a document that {@link decodeState} refuses: every field
 * this release knows is valid, and none of the rest is one an earlier release wrote.
 */
export const likelyWrittenByNewer = (input: unknown): Effect.Effect<boolean> =>
  validateKnownFields(input).pipe(
    Effect.map(() => holdsEarlierFields(input) === false),
    Effect.orElseSucceed(() => false),
  );

/** Decodes the state document of the current format. */
export const decodeState = (input: unknown): Effect.Effect<State, Schema.SchemaError> =>
  validatePersistableState(input);

/** The link record as the document spells it, with the identity fields before the obligation. */
const linkRecordOf = (record: LinkRecord): LinkRecord => ({
  destinationPath: record.destinationPath,
  sourceDirectoryPath: record.sourceDirectoryPath,
  resource: record.resource,
  target: record.target,
  delivery: record.delivery,
  ...(record.owner === undefined ? {} : { owner: record.owner }),
  ...(record.removal === undefined ? {} : { removal: record.removal }),
  ...(record.pendingOnly === true ? { pendingOnly: true as const } : {}),
});

type ProjectSlices = NonNullable<State["data"]["projects"][number]["extensions"]>;

/** A project's extension slices with the docs attachments in canonical order. */
const canonicalProjectSlices = (slices: ProjectSlices): ProjectSlices =>
  slices.docs === undefined
    ? slices
    : {
        ...slices,
        docs: {
          attachments: byKey(slices.docs.attachments, (attachment) =>
            docsResourceIdentity(attachment),
          ),
          ...(slices.docs.destination === undefined
            ? {}
            : { destination: slices.docs.destination }),
        },
      };

/** Whether a namespace has profile layers; one without writes no key for them. */
const hasLayers = (
  layers: ReadonlyArray<ProfileLayer> | undefined,
): layers is ReadonlyArray<ProfileLayer> => layers !== undefined && layers.length > 0;

/**
 * Validates and canonically orders the state document for stable, readable bytes. `format` is the
 * document's first field: routing a file reads nothing else.
 */
export const encodeState = (input: State): Effect.Effect<State, Schema.SchemaError> =>
  validatePersistableState(input).pipe(
    Effect.map((state) => ({
      format: state.format,
      data: {
        enabledAdapters: [...state.data.enabledAdapters].sort(compareCodeUnits),
        ...(state.data.enabledExtensions === undefined
          ? {}
          : { enabledExtensions: [...state.data.enabledExtensions].sort(compareCodeUnits) }),
        ...(state.data.extensions === undefined ? {} : { extensions: state.data.extensions }),
        sources: byKey(state.data.sources, (source) => source.id),
        ...(state.data.profileApplications === undefined
          ? {}
          : { profileApplications: state.data.profileApplications }),
        projects: byKey(state.data.projects, (project) => project.name).map((project) => ({
          name: project.name,
          gitCommonDirectory: project.gitCommonDirectory,
          roots: [...project.roots].sort(compareCodeUnits),
          removingRoots: [...project.removingRoots].sort(compareCodeUnits),
          ...(project.removalIntent === undefined ? {} : { removalIntent: project.removalIntent }),
          ...(project.choices === undefined
            ? {}
            : {
                choices: byKey(project.choices, (choice) =>
                  resourceAddressIdentity(choice.address),
                ),
              }),
          ...(hasLayers(project.profileLayers) ? { profileLayers: project.profileLayers } : {}),
          ...(project.extensions === undefined
            ? {}
            : { extensions: canonicalProjectSlices(project.extensions) }),
          ...(project.projectHookAdapters === undefined || project.projectHookAdapters.length === 0
            ? {}
            : { projectHookAdapters: [...project.projectHookAdapters].sort(compareCodeUnits) }),
        })),
        userChoices: byKey(state.data.userChoices, (choice) =>
          resourceAddressIdentity(choice.address),
        ),
        ...(hasLayers(state.data.userProfileLayers)
          ? { userProfileLayers: state.data.userProfileLayers }
          : {}),
        links: byKey(state.data.links, (record) => record.destinationPath).map(linkRecordOf),
        ...(state.data.settingsEntries === undefined || state.data.settingsEntries.length === 0
          ? {}
          : { settingsEntries: byKey(state.data.settingsEntries, settingsEntryRecordIdentity) }),
        ...(state.data.guidanceOwners === undefined || state.data.guidanceOwners.length === 0
          ? {}
          : { guidanceOwners: byKey(state.data.guidanceOwners, ({ name }) => name) }),
        ...(state.data.journal === undefined ? {} : { journal: state.data.journal }),
      },
    })),
  );
