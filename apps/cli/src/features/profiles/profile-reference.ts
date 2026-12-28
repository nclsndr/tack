import { Effect } from "effect";
import { resolveProfile } from "../../domain/profiles/profile-resolution.ts";
import { profileOwner, readDeclaredProfile } from "../sources/declared-profile.ts";
import type { DeclaredSourceInspection } from "../../domain/sources/source-inspection.ts";
import type { CommandSnapshot } from "../snapshot/command-snapshot.ts";

/** The healthy source and the profile a `SOURCE:PROFILE` names, or why it names none. */
export const registeredProfileOwner = (
  sources: ReadonlyArray<DeclaredSourceInspection>,
  reference: string,
) => {
  const [sourceName, profileName, extra] = reference.split(":");
  const owner = profileOwner(sources, sourceName);
  return owner?.status !== "healthy" || profileName === undefined || extra !== undefined
    ? {
        owner: undefined,
        profileName: undefined,
        finding: {
          code: "profile-source-linkage",
          message: `Use an unambiguous registered SOURCE:PROFILE. Register missing sources or give clashing sources distinct portable names; this operation never fetches them.${
            reference.startsWith("bundle-") === true
              ? " Tack removes a bundle revision and its `bundle-` label once nothing refers to it: to use it again, apply its archive with `tack bundle apply FILE --force`."
              : ""
          }`,
        },
      }
    : { owner, profileName };
};

/** Reads one declared profile through registered source identity, without fetching or executing. */
export const readRegisteredProfile = Effect.fnUntraced(function* (
  snapshot: CommandSnapshot,
  reference: string,
) {
  const sources = yield* snapshot.sourceInspections;
  const named = registeredProfileOwner(sources, reference);
  if (named.owner === undefined) return { resolved: undefined, findings: [named.finding] };
  const { owner, profileName } = named;
  const loaded = yield* readDeclaredProfile(owner, profileName, reference);
  if (loaded.profile === undefined || loaded.findings.length > 0)
    return { resolved: undefined, findings: loaded.findings };
  const catalog = yield* snapshot.catalog;
  const inventory = resolveProfile(loaded.profile, owner.registration.id, catalog, loaded.file);
  return {
    resolved: { owner, profile: loaded.profile, file: loaded.file, inventory, catalog },
    findings: inventory.findings.filter((finding) => finding.severity === "error"),
  };
});

/** A profile whose declaration, source mapping and fixed inventory were observed together. */
export type RegisteredProfile = NonNullable<
  Effect.Success<ReturnType<typeof readRegisteredProfile>>["resolved"]
>;
