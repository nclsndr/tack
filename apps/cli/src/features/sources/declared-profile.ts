import { Effect } from "effect";
import type { DeclaredSourceInspection } from "../../domain/sources/source-inspection.ts";
import { declarationFileName } from "./declaration-file.ts";
import { profileDeclarations } from "./profile-declarations.ts";
import { readProfileFile } from "./profile-files.ts";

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

/** The `SOURCE:PROFILE` that names a profile, when one label names its healthy source. */
export const profileReference = (
  sources: ReadonlyArray<DeclaredSourceInspection>,
  source: DeclaredSourceInspection,
  profileName: string,
): string | undefined =>
  source.label !== undefined && profileOwner(sources, source.label) === source
    ? `${source.label}:${profileName}`
    : undefined;

/**
 * Reads one profile a healthy source declares; `reference` names it in a finding. A broken sibling
 * declaration is a finding beside a readable profile, so each caller decides whether it refuses.
 */
export const readDeclaredProfile = Effect.fnUntraced(function* (
  owner: Extract<DeclaredSourceInspection, { readonly status: "healthy" }>,
  profileName: string,
  reference: string,
) {
  const declared = profileDeclarations(owner.registration.canonicalPath, owner.declaration);
  const profileDeclaration = declared.declarations.find((entry) => entry.name === profileName);
  if (profileDeclaration === undefined)
    return {
      profile: undefined,
      // What stopped the read, and the file it concerns, apart from a broken sibling declaration.
      failure: {
        code: declared.duplicates.some((entry) => entry.name === profileName)
          ? ("profile-declaration-duplicate" as const)
          : ("profile-undeclared" as const),
        file: `${owner.registration.canonicalPath}/${declarationFileName}`,
      },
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
  return loaded.profile === undefined
    ? {
        profile: undefined,
        failure: { code: loaded.code, file: loaded.file },
        findings: [...declared.findings, ...loaded.findings],
      }
    : { profile: loaded.profile, file: loaded.file, findings: declared.findings };
});
