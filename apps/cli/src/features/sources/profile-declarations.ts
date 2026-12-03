import { Option, Schema } from "effect";
import {
  ProfileDeclarationSchema,
  type ProfileDeclaration,
  type ProfileFinding,
} from "../../domain/profiles/profile-schema.ts";
import type { SourceDeclaration } from "../../domain/sources/source-schema.ts";

/** Creates a structural finding at the authored file or declaration field. */
export const profileStructureFinding = (
  file: string,
  code: string,
  message: string,
  remedy: string,
  field?: string,
): ProfileFinding => ({
  code,
  category: "structure",
  severity: "error",
  file,
  message,
  remedy,
  ...(field === undefined ? {} : { field }),
});

/** Decodes declarations independently, retaining valid entries beside broken ones. */
export const profileDeclarations = (
  sourcePath: string,
  declaration: SourceDeclaration,
): {
  readonly declarations: ReadonlyArray<ProfileDeclaration>;
  /** The declarations left out because another one has their name or their file. */
  readonly duplicates: ReadonlyArray<ProfileDeclaration>;
  readonly findings: ReadonlyArray<ProfileFinding>;
} => {
  if (declaration.profiles === undefined) return { declarations: [], duplicates: [], findings: [] };
  const file = `${sourcePath}/tack.yaml`;
  if (Array.isArray(declaration.profiles) === false)
    return {
      declarations: [],
      duplicates: [],
      findings: [
        profileStructureFinding(
          file,
          "profile-declaration-invalid",
          "profiles must be a list.",
          "Use profiles: [{ name: ci, path: profiles/ci.yaml }].",
          "profiles",
        ),
      ],
    };
  const decoded = declaration.profiles.map((value: unknown, index: number) => {
    const result = Schema.decodeUnknownOption(ProfileDeclarationSchema, {
      onExcessProperty: "error",
    })(value);
    return Option.isSome(result)
      ? { profileDeclaration: result.value }
      : {
          finding: profileStructureFinding(
            file,
            "profile-declaration-invalid",
            "A profile declaration needs a portable name and source-relative path.",
            "Use only name and path on each profile declaration.",
            `profiles[${index}]`,
          ),
        };
  });
  const declarations = decoded.flatMap((entry) =>
    entry.profileDeclaration === undefined ? [] : [entry.profileDeclaration],
  );
  const duplicates = declarations.filter((entry, index) =>
    declarations.some(
      (other, otherIndex) =>
        index !== otherIndex && (other.name === entry.name || other.path === entry.path),
    ),
  );
  return {
    declarations: declarations.filter((entry) => duplicates.includes(entry) === false),
    duplicates,
    findings: [
      ...decoded.flatMap((entry) => (entry.finding === undefined ? [] : [entry.finding])),
      ...duplicates.map((entry) =>
        profileStructureFinding(
          file,
          "profile-declaration-duplicate",
          `Profile ${entry.name} has a duplicate name or path.`,
          "Give every profile a distinct name and file.",
          "profiles",
        ),
      ),
    ],
  };
};
