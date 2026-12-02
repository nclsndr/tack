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

/**
 * Reads one layer's profile from its registered source as it is now. A layer that cannot be read
 * brings nothing, and a member that does not resolve is left out; both say why. Required
 * dependencies are not read here: the selection that holds the layer resolves them.
 */
export const resolveProfileLayer = Effect.fnUntraced(function* (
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
      ...named,
      resolution: "unavailable" as const,
      members: [],
      issues: [
        {
          code: "profile-source-unregistered",
          message: `The source that declares profile ${layer.profileName} is not registered and healthy.`,
        },
      ],
    };
  const loaded = yield* readDeclaredProfile(
    owner,
    layer.profileName,
    reference ?? layer.profileName,
  );
  if (loaded.profile === undefined)
    return {
      ...named,
      resolution: "unavailable" as const,
      members: [],
      issues: loaded.findings.map(({ code, message }) => ({ code, message })),
    };
  const { direct, findings } = resolveProfileMembers(
    loaded.profile,
    owner.registration.id,
    catalog,
    loaded.file,
  );
  const errors = findings.filter((finding) => profileHasErrors([finding]));
  return {
    ...named,
    resolution: errors.length === 0 ? ("complete" as const) : ("incomplete" as const),
    members: direct,
    issues: errors.map(({ code, message }) => ({ code, message })),
  };
});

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
