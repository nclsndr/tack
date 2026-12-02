import { Effect, Schema } from "effect";
import { compareCodeUnits } from "../../domain/identity/ordering.ts";
import { NamespaceSchema } from "../../domain/choices/choice-schema.ts";
import { ProfileFindingSchema } from "../../domain/profiles/profile-schema.ts";
import type { StateOptions } from "../../services/state-store.ts";
import { readInvocationSnapshot } from "../snapshot/command-snapshot.ts";
import { profileDeclarations } from "../sources/profile-declarations.ts";
import { profileOwner } from "./profile-reference.ts";

/** One declared profile, the source that declares it and where it is applied. */
const ListedProfileSchema = Schema.Struct({
  /** The `SOURCE:PROFILE` that `profile apply` takes; absent when no unique label names the source. */
  reference: Schema.optionalKey(Schema.String),
  name: Schema.String,
  path: Schema.String,
  source: Schema.Struct({
    label: Schema.optionalKey(Schema.String),
    path: Schema.String,
    registrationId: Schema.String,
  }),
  appliedTo: Schema.Array(NamespaceSchema),
});

/** The declared profiles of every healthy registered source, and the declarations that are broken. */
export const ProfileListPayloadSchema = Schema.Struct({
  kind: Schema.Literal("profile-list"),
  profiles: Schema.Array(ListedProfileSchema),
  findings: Schema.Array(ProfileFindingSchema),
});
type ProfileList = Omit<typeof ProfileListPayloadSchema.Type, "kind">;

/**
 * Lists the profiles that registered sources declare, by source path, then in declared order, read
 * from the declarations the catalog uses.
 * It reads no profile file and writes nothing; `tack check` validates the files.
 */
export const listProfiles = Effect.fnUntraced(function* (stateOptions: StateOptions) {
  const snapshot = yield* readInvocationSnapshot(stateOptions);
  const sources = yield* snapshot.sourceInspections;
  const applications = snapshot.state.data.profileApplications ?? [];
  // Registration IDs are random, so the list follows source paths to read the same on every run.
  const byPath = sources.toSorted((left, right) =>
    compareCodeUnits(left.registration.canonicalPath, right.registration.canonicalPath),
  );
  return byPath.reduce<ProfileList>(
    (list, source) => {
      if (source.status !== "healthy") return list;
      const declared = profileDeclarations(source.registration.canonicalPath, source.declaration);
      const reference =
        source.label !== undefined && profileOwner(sources, source.label) === source
          ? source.label
          : undefined;
      return {
        profiles: [
          ...list.profiles,
          ...declared.declarations.map((profileDeclaration) => ({
            ...(reference === undefined
              ? {}
              : { reference: `${reference}:${profileDeclaration.name}` }),
            name: profileDeclaration.name,
            path: profileDeclaration.path,
            source: {
              ...(source.label === undefined ? {} : { label: source.label }),
              path: source.registration.canonicalPath,
              registrationId: source.registration.id,
            },
            appliedTo: applications
              .filter(
                (application) =>
                  application.sourceRegistrationId === source.registration.id &&
                  application.profileName === profileDeclaration.name,
              )
              .map((application) => application.namespace),
          })),
        ],
        findings: [...list.findings, ...declared.findings],
      };
    },
    { profiles: [], findings: [] },
  );
});
