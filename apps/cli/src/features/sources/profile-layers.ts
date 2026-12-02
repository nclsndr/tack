import { Effect } from "effect";
import type { ProfileLayer } from "../../domain/choices/profile-layer-schema.ts";
import type { ResolvedProfileLayer } from "../../domain/choices/profile-layer.ts";
import { profileHasErrors } from "../../domain/profiles/profile-policy.ts";
import { resolveProfileMembers } from "../../domain/profiles/profile-resolution.ts";
import type { Catalog } from "../../domain/sources/catalog-schema.ts";
import type { DeclaredSourceInspection } from "../../domain/sources/source-inspection.ts";
import { allProfileLayers } from "../../domain/state/state-intent.ts";
import type { State } from "../../domain/state/state-schema.ts";
import { profileReference, readDeclaredProfile } from "./declared-profile.ts";

/** Each thing that does not resolve once, with what repairs it. */
const issuesOf = (
  findings: ReadonlyArray<{
    readonly code: string;
    readonly message: string;
    readonly remedy?: string;
  }>,
) => [
  ...new Map(
    findings.map(({ code, message, remedy }) => [
      `${code}\u0000${message}`,
      { code, message: remedy === undefined ? message : `${message} ${remedy}` },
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
          {
            code: "profile-source-unregistered",
            message: `The source that declares profile ${layer.profileName} is not registered and healthy.`,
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
        issues: issuesOf(loaded.findings),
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
