import { Effect } from "effect";
import { resolveProfile } from "../../domain/profiles/profile-resolution.ts";
import { readProfileFile } from "../sources/profile-files.ts";
import { profileDeclarations } from "../sources/profile-declarations.ts";
import type { DeclaredSourceInspection } from "../../domain/sources/source-inspection.ts";
import type { CommandSnapshot } from "../snapshot/command-snapshot.ts";

/**
 * The one healthy source a `SOURCE:PROFILE` reference names by its label, or `undefined` when no
 * healthy source or more than one carries that label.
 */
export const profileOwner = <Source extends DeclaredSourceInspection>(
  sources: ReadonlyArray<Source>,
  sourceName: string | undefined,
) => {
  const matches = sources.filter(
    (source) => source.label === sourceName && source.status === "healthy",
  );
  return matches.length === 1 ? matches[0] : undefined;
};

/** Reads one declared profile through registered source identity, without fetching or executing. */
export const readRegisteredProfile = Effect.fnUntraced(function* (
  snapshot: CommandSnapshot,
  reference: string,
) {
  const sources = yield* snapshot.sourceInspections;
  const [sourceName, profileName, extra] = reference.split(":");
  const owner = profileOwner(sources, sourceName);
  if (owner?.status !== "healthy" || profileName === undefined || extra !== undefined)
    return {
      resolved: undefined,
      findings: [
        {
          code: "profile-source-linkage",
          message:
            "Use an unambiguous registered SOURCE:PROFILE. Register missing sources or give clashing sources distinct portable names; this operation never fetches them.",
        },
      ],
    };
  const declared = profileDeclarations(owner.registration.canonicalPath, owner.declaration);
  const profileDeclaration = declared.declarations.find((entry) => entry.name === profileName);
  if (profileDeclaration === undefined)
    return {
      resolved: undefined,
      findings: [
        ...declared.findings,
        {
          code: "profile-undeclared",
          message: `${reference} is not declared. Declare it in the profiles list of its tack.yaml.`,
        },
      ],
    };
  const loaded = yield* readProfileFile(
    owner.registration.canonicalPath,
    owner.declaration,
    profileDeclaration,
  );
  if (loaded.profile === undefined || declared.findings.length > 0)
    return { resolved: undefined, findings: [...declared.findings, ...loaded.findings] };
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
