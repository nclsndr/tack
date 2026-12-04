import { Effect, Schema } from "effect";
import { compareCodeUnits } from "../../domain/identity/ordering.ts";
import { NamespaceSchema } from "../../domain/choices/choice-schema.ts";
import { ProfileFindingSchema } from "../../domain/profiles/profile-schema.ts";
import type { StateOptions } from "../../services/state-store.ts";
import { allProfileLayers } from "../../domain/state/state-intent.ts";
import { readInvocationSnapshot } from "../snapshot/command-snapshot.ts";
import { profileDeclarations } from "../sources/profile-declarations.ts";
import { profileReference } from "../sources/declared-profile.ts";

/** One declared profile, the source that declares it, and where it is enabled or applied. */
const ListedProfileSchema = Schema.Struct({
  /** The `SOURCE:PROFILE` that `profile enable` and `profile apply` take; absent when no unique label names the source. */
  reference: Schema.optionalKey(Schema.String),
  name: Schema.String,
  path: Schema.String,
  source: Schema.Struct({
    label: Schema.optionalKey(Schema.String),
    path: Schema.String,
    registrationId: Schema.String,
  }),
  /** The namespaces a fixed profile application gives to this profile. */
  appliedTo: Schema.Array(NamespaceSchema),
  /** The namespaces that hold this profile as a layer. */
  enabledFor: Schema.Array(NamespaceSchema),
});

/** The declared profiles of every healthy registered source, and the declarations that are broken. */
export const ProfileListPayloadSchema = Schema.Struct({
  kind: Schema.Literal("profile-list"),
  profiles: Schema.Array(ListedProfileSchema),
  findings: Schema.Array(ProfileFindingSchema),
});
type ProfileList = Omit<typeof ProfileListPayloadSchema.Type, "kind">;

const optionalReference = (reference: string | undefined) =>
  reference === undefined ? {} : { reference };

const isOf =
  (sourceRegistrationId: string, profileName: string) =>
  (use: { readonly sourceRegistrationId: string; readonly profileName: string }) =>
    use.sourceRegistrationId === sourceRegistrationId && use.profileName === profileName;

/**
 * Lists the profiles that registered sources declare, by source path, then in declared order, read
 * from the declarations the catalog uses.
 * It reads no profile file and writes nothing; `tack profile check` validates the files.
 */
export const listProfiles = Effect.fnUntraced(function* (stateOptions: StateOptions) {
  const snapshot = yield* readInvocationSnapshot(stateOptions);
  const sources = yield* snapshot.sourceInspections;
  const applications = snapshot.state.data.profileApplications ?? [];
  const layers = allProfileLayers(snapshot.state);
  // Registration IDs are random, so the list follows source paths to read the same on every run.
  const byPath = sources.toSorted((left, right) =>
    compareCodeUnits(left.registration.canonicalPath, right.registration.canonicalPath),
  );
  return byPath.reduce<ProfileList>(
    (list, source) => {
      if (source.status !== "healthy") return list;
      const declared = profileDeclarations(source.registration.canonicalPath, source.declaration);
      return {
        profiles: [
          ...list.profiles,
          ...declared.declarations.map((profileDeclaration) => ({
            ...optionalReference(profileReference(sources, source, profileDeclaration.name)),
            name: profileDeclaration.name,
            path: profileDeclaration.path,
            source: {
              ...(source.label === undefined ? {} : { label: source.label }),
              path: source.registration.canonicalPath,
              registrationId: source.registration.id,
            },
            appliedTo: applications
              .filter(isOf(source.registration.id, profileDeclaration.name))
              .map((application) => application.namespace),
            enabledFor: layers
              .filter(isOf(source.registration.id, profileDeclaration.name))
              .map((layer) => layer.namespace),
          })),
        ],
        findings: [...list.findings, ...declared.findings],
      };
    },
    { profiles: [], findings: [] },
  );
});
