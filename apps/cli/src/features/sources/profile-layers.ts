import { Effect } from "effect";
import type { ProfileLayer } from "../../domain/choices/profile-layer-schema.ts";
import type { ResolvedProfileLayer } from "../../domain/choices/profile-layer.ts";
import { profileHasErrors } from "../../domain/profiles/profile-policy.ts";
import { resolveProfileMembers } from "../../domain/profiles/profile-resolution.ts";
import type { ProfileFinding } from "../../domain/profiles/profile-schema.ts";
import type { Catalog } from "../../domain/sources/catalog-schema.ts";
import type { DeclaredSourceInspection } from "../../domain/sources/source-inspection.ts";
import { allProfileLayers } from "../../domain/state/state-intent.ts";
import type { State } from "../../domain/state/state-schema.ts";
import type { ProfileFileFailure } from "./profile-files.ts";
import { profileReference, readDeclaredProfile } from "./declared-profile.ts";

/**
 * Why a profile cannot be read, and what repairs it. The cause completes "The profile NAME", and
 * the file is the profile file, or the tack.yaml when the declaration is the cause. The details, such
 * as the line of a syntax error, are what `tack profile check` adds.
 */
const unreadable: {
  readonly [
    Code in ProfileFileFailure | "profile-undeclared" | "profile-declaration-duplicate"
  ]: readonly [cause: (file: string) => string, repair: string];
} = {
  "profile-declaration-path-missing": [(file) => `is missing from ${file}`, "Restore the file."],
  "profile-undeclared": [
    (file) => `is missing from the profiles list of ${file}`,
    "Declare it again.",
  ],
  "profile-declaration-duplicate": [
    (file) => `cannot be read: ${file} declares its name or its file more than once`,
    "Keep one declaration.",
  ],
  "profile-path-invalid": [
    (file) => `cannot be read: ${file} is not a path its source can declare`,
    "Declare a source-relative path to a profile file.",
  ],
  "profile-resource-unreadable": [
    (file) => `cannot be read: ${file} is not readable`,
    "Make the file readable.",
  ],
  "profile-schema-invalid": [
    (file) => `cannot be read: ${file} is not a valid profile file`,
    "Repair the file.",
  ],
  "profile-version-unsupported": [
    (file) => `cannot be read: ${file} has a version this release does not support`,
    "Use profile version 1.",
  ],
  "profile-declaration-mismatch": [
    (file) => `cannot be read: ${file} names another profile`,
    "Make the name field of the file and its declared name agree.",
  ],
  "profile-path-wrong-type": [
    (file) => `cannot be read: ${file} is not a regular file`,
    "Declare a YAML file.",
  ],
  "profile-declaration-path-outside-source": [
    (file) => `cannot be read: ${file} is outside its source`,
    "Move the file into the source.",
  ],
  "profile-declaration-reaches-source": [
    (file) => `cannot be read: ${file} belongs to another source`,
    "Move the file out of that source.",
  ],
  "declaration-path-overlap": [
    (file) => `cannot be read: ${file} also belongs to another entry of tack.yaml`,
    "Exclude the file from that entry, or move it out.",
  ],
};

/** The one issue of a profile that cannot be read. */
const unreadableIssue = (
  name: string,
  { code, file }: { readonly code: keyof typeof unreadable; readonly file: string },
) => {
  const [cause, repair] = unreadable[code];
  return { code, message: `The profile ${name} ${cause(file)}. ${repair}` };
};

/** Each thing that does not resolve once, with what repairs it. */
const issuesOf = (findings: ReadonlyArray<ProfileFinding>) => [
  ...new Map(
    findings.map(({ code, message, remedy }) => [
      `${code}\u0000${message}`,
      { code, message: `${message} ${remedy}` },
    ]),
  ).values(),
];

/**
 * Reads one layer's profile from its registered source as it is now. A layer that cannot be read
 * brings nothing, and a member that does not resolve is left out; both say why. Required
 * dependencies are not read here: the selection that holds the layer resolves them. `builtins` are
 * the built-in skills the profile names, which no profile controls.
 */
export const readProfileLayer = Effect.fnUntraced(function* (
  sources: ReadonlyArray<DeclaredSourceInspection>,
  catalog: Catalog,
  layer: ProfileLayer,
) {
  const owner = sources.find((source) => source.registration.id === layer.sourceRegistrationId);
  const reference =
    owner === undefined ? undefined : profileReference(sources, owner, layer.profileName);
  const named = {
    sourceRegistrationId: layer.sourceRegistrationId,
    profileName: layer.profileName,
    ...(reference === undefined ? {} : { reference }),
    ...(owner === undefined ? {} : { sourcePath: owner.registration.canonicalPath }),
  };
  if (owner?.status !== "healthy")
    return {
      builtins: [],
      layer: {
        ...named,
        resolution: "unavailable" as const,
        members: [],
        issues: [
          owner === undefined
            ? {
                code: "profile-source-unregistered",
                message: `The profile ${layer.profileName} cannot be read: its source is no longer registered.`,
              }
            : {
                code: "profile-source-unhealthy",
                message: `The profile ${layer.profileName} cannot be read: its source at ${owner.registration.canonicalPath} is not healthy. Restore or repair the source.`,
              },
        ],
      },
    };
  const loaded = yield* readDeclaredProfile(
    owner,
    layer.profileName,
    reference ?? layer.profileName,
  );
  if (loaded.profile === undefined)
    return {
      builtins: [],
      layer: {
        ...named,
        resolution: "unavailable" as const,
        members: [],
        issues: [unreadableIssue(reference ?? layer.profileName, loaded.failure)],
      },
    };
  const { direct, builtins, findings } = resolveProfileMembers(
    loaded.profile,
    owner.registration.id,
    catalog,
    loaded.file,
  );
  const errors = findings.filter((finding) => profileHasErrors([finding]));
  return {
    builtins,
    layer: {
      ...named,
      resolution: errors.length === 0 ? ("complete" as const) : ("incomplete" as const),
      members: direct,
      issues: issuesOf(errors),
    },
  };
});

/** One layer as its registered source declares it now; see {@link readProfileLayer}. */
export const resolveProfileLayer = (
  sources: ReadonlyArray<DeclaredSourceInspection>,
  catalog: Catalog,
  layer: ProfileLayer,
) => Effect.map(readProfileLayer(sources, catalog, layer), (read) => read.layer);

/** Reads every enabled profile layer of a state once, the user's first; none reads no file. */
export const resolveProfileLayers = (
  state: State,
  sources: ReadonlyArray<DeclaredSourceInspection>,
  catalog: Catalog,
) =>
  Effect.forEach(allProfileLayers(state), ({ namespace, ...layer }) =>
    Effect.map(resolveProfileLayer(sources, catalog, layer), (resolved): ResolvedProfileLayer => ({
      ...resolved,
      namespace,
    })),
  );
