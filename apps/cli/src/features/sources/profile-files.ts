import { Yaml } from "../../domain/runtime-neutral.ts";
import { Effect, FileSystem, Path, Result, Schema } from "effect";
import {
  ProfileSchema,
  type ProfileDeclaration,
  type ProfileFinding,
} from "../../domain/profiles/profile-schema.ts";
import type { SourceDeclaration } from "../../domain/sources/source-schema.ts";
import { profileDeclarations, profileStructureFinding } from "./profile-declarations.ts";
import { profileOverlap } from "./resource-declarations.ts";
import { declaredPathSyntaxIssue, resolveDeclaredPath } from "./declared-path.ts";
import { checkDeclarationVersion, declarationFileName } from "./declaration-file.ts";

/** Why a declared profile file cannot be read. */
export type ProfileFileFailure =
  | "declaration-path-overlap"
  | "profile-declaration-mismatch"
  | "profile-declaration-path-missing"
  | "profile-declaration-path-outside-source"
  | "profile-declaration-reaches-source"
  | "profile-path-invalid"
  | "profile-path-wrong-type"
  | "profile-resource-unreadable"
  | "profile-schema-invalid"
  | "profile-version-unsupported";

/**
 * Reads a declared file without importing any source content. A file that a skills, commands,
 * context, scripts or docs entry also owns is refused, like any two overlapping entries.
 */
export const readProfileFile = Effect.fnUntraced(function* (
  sourcePath: string,
  declaration: SourceDeclaration,
  profileDeclaration: ProfileDeclaration,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(sourcePath, profileDeclaration.path);
  const fail = (code: ProfileFileFailure, message: string, remedy: string) => ({
    profile: undefined,
    file,
    code,
    findings: [profileStructureFinding(file, code, message, remedy)],
  });
  const syntax = declaredPathSyntaxIssue(profileDeclaration.path);
  if (syntax !== undefined || profileDeclaration.path === declarationFileName)
    return fail(
      "profile-path-invalid",
      syntax ?? "A profile cannot be tack.yaml.",
      "Choose a source-relative profile file without . or .. segments.",
    );
  const resolved = yield* resolveDeclaredPath(sourcePath, profileDeclaration.path);
  if (resolved.ok === false)
    return fail(
      `profile-${resolved.code}`,
      resolved.message,
      "Create the profile file inside its source, or repair its declaration path.",
    );
  if (resolved.type !== "File")
    return fail(
      "profile-path-wrong-type",
      "A profile must be a regular file.",
      "Declare a YAML file.",
    );
  const overlap = yield* profileOverlap(sourcePath, declaration, profileDeclaration.path);
  if (overlap !== undefined)
    return fail(
      "declaration-path-overlap",
      overlap,
      "Exclude the profile file from the folder entry that holds it, move it out, or keep one of them.",
    );
  return yield* Effect.gen(function* () {
    const content = yield* fs.readFileString(resolved.resolved);
    const raw = yield* Effect.fromResult(Result.mapError(Yaml.read(content), String));
    if (checkDeclarationVersion(raw, [1]) === false)
      return fail(
        "profile-version-unsupported",
        "This profile file version is unsupported.",
        "Use profile version 1 with this release.",
      );
    const profile = yield* Schema.decodeUnknownEffect(ProfileSchema, { onExcessProperty: "error" })(
      raw,
    ).pipe(Effect.mapError((error) => error.message));
    if (profile.name !== profileDeclaration.name)
      return fail(
        "profile-declaration-mismatch",
        `The file names ${profile.name}, but tack.yaml declares ${profileDeclaration.name}.`,
        "Make the name field of the file and its declared name agree.",
      );
    return {
      profile,
      file,
      findings: [] as ReadonlyArray<ProfileFinding>,
    };
  }).pipe(
    Effect.catch((error) =>
      Effect.succeed(
        fail(
          "profile-schema-invalid",
          typeof error === "string" ? error : error.message,
          "Repair the profile file using version, name, depends-on and members only.",
        ),
      ),
    ),
  );
});

/** Checks all declared files, with no recipient state or external source resolution. */
export const checkProfileDeclarations = Effect.fnUntraced(function* (
  sourcePath: string,
  declaration: SourceDeclaration,
) {
  const declarations = profileDeclarations(sourcePath, declaration);
  const files = yield* Effect.forEach(declarations.declarations, (profileDeclaration) =>
    readProfileFile(sourcePath, declaration, profileDeclaration),
  );
  return [...declarations.findings, ...files.flatMap((file) => file.findings)];
});
