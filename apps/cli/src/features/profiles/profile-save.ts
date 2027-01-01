import { Yaml } from "../../domain/runtime-neutral.ts";
import {
  acquireExclusiveLock,
  LockBusyError,
  type LockProtocol,
} from "../../services/exclusive-lock.ts";
import { profileHasErrors } from "../../domain/profiles/profile-policy.ts";
import { Effect, FileSystem, Path, Result, Schema } from "effect";
import {
  ProfileSchema,
  type Profile,
  type ProfileCheckReport,
  type ProfileSaveReport,
} from "../../domain/profiles/profile-schema.ts";
import { resolveProfile } from "../../domain/profiles/profile-resolution.ts";
import { declareProfileText } from "../../domain/profiles/profile-declaration-text.ts";
import type { StateOptions } from "../../services/state-store.ts";
import { profileContext } from "./profile-check.ts";
import { readProfileFile } from "../sources/profile-files.ts";
import { profileDeclarations } from "../sources/profile-declarations.ts";
import {
  declarationFileName,
  decodeDeclaration,
  readDeclarationText,
} from "../sources/declaration-file.ts";

const saveLockProtocol: LockProtocol = {
  record: (pid) => `${pid}:${crypto.randomUUID()}\n`,
  holder: (record) => {
    const matched = /^([1-9]\d*):[0-9a-f-]+\n$/.exec(record);
    if (matched === null) return undefined;
    const pid = Number(matched[1]);
    return Number.isSafeInteger(pid) ? { pid } : undefined;
  },
  fileMode: 0o600,
  directoryMode: 0o700,
};

/** Validates complete linkage, then writes only the manifest and its explicit declaration. */
export const saveProfile = Effect.fnUntraced(function* (
  options: StateOptions,
  request: {
    readonly sourcePath: string;
    readonly profile: Profile;
    readonly expectedContent?: string;
  },
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const context = yield* profileContext(options, request.sourcePath);
  const sourcePath = context.source.canonicalPath;
  const profile = yield* Schema.decodeUnknownEffect(ProfileSchema, { onExcessProperty: "error" })(
    request.profile,
  ).pipe(Effect.orDie);
  const declared = profileDeclarations(sourcePath, context.source.declaration);
  const existing = declared.declarations.find((entry) => entry.name === profile.name);
  const profileDeclaration = existing ?? {
    name: profile.name,
    path: `profiles/${profile.name}.yaml`,
  };
  const file = path.join(sourcePath, profileDeclaration.path);
  const resolution = resolveProfile(profile, context.registration.id, context.catalog, file);
  const report: ProfileCheckReport = {
    kind: "profile-check",
    sourcePath,
    profileName: profile.name,
    structural: declared.findings.length === 0 ? "valid" : "invalid",
    ...resolution,
    findings: [...declared.findings, ...resolution.findings],
  };
  const refused = (code: string, message: string, remedy?: string) => ({
    saved: false,
    report: {
      ...report,
      structural: "invalid" as const,
      findings: [
        ...report.findings,
        {
          code,
          category: "structure" as const,
          severity: "error" as const,
          file,
          message,
          ...(remedy === undefined ? {} : { remedy }),
        },
      ],
    } satisfies ProfileSaveReport,
  });
  /** Refuses because the files are not what the save started from, which a reload can resolve. */
  const conflicted = (message: string) =>
    refused(
      "profile-save-conflict",
      message,
      "Reload the profile and resolve this conflict before saving.",
    );
  if (context.registration.bundle !== undefined)
    return refused(
      "profile-bundle-immutable",
      "Verified bundle projections are retained content. Copy members into an authored source instead of editing artifact bytes.",
    );
  if (profileHasErrors(report.findings) === true) return { saved: false, report };
  return yield* Effect.acquireUseRelease(
    acquireExclusiveLock(path.join(sourcePath, ".tack-profile-save.lock"), saveLockProtocol).pipe(
      Effect.result,
    ),
    (acquired) => {
      if (acquired._tag === "Failure")
        return Effect.succeed(
          refused(
            "profile-save-conflict",
            acquired.failure instanceof LockBusyError
              ? "The source is locked by another save. Reload and retry after it finishes."
              : `Cannot safely lock this source: ${acquired.failure.message}`,
          ),
        );
      return Effect.scoped(
        Effect.gen(function* () {
          let profileBefore: string | undefined;
          if (existing !== undefined) {
            const loaded = yield* readProfileFile(sourcePath, context.source.declaration, existing);
            if (loaded.profile === undefined)
              return {
                saved: false,
                report: { ...report, structural: "invalid" as const, findings: loaded.findings },
              };
            profileBefore = yield* fs.readFileString(file);
            if (request.expectedContent !== undefined && profileBefore !== request.expectedContent)
              return conflicted("The profile changed after editing began.");
          } else if (yield* fs.exists(file))
            return conflicted("The undeclared destination already exists.");
          const declarationFile = path.join(sourcePath, declarationFileName);
          const declarationBefore = yield* readDeclarationText(sourcePath);
          // A declaration that no longer parses changed after validation, as an edited one did.
          const parsedBefore = Yaml.read(declarationBefore);
          const observed = Result.isFailure(parsedBefore)
            ? undefined
            : yield* decodeDeclaration(parsedBefore.success).pipe(Effect.orDie);
          if (
            observed === undefined ||
            JSON.stringify(observed) !== JSON.stringify(context.source.declaration)
          )
            return conflicted("The source declaration changed after validation.");
          const declaredText = declareProfileText(declarationBefore, [
            ...declared.declarations,
            profileDeclaration,
          ]);
          if (existing === undefined && declaredText.error !== undefined)
            return refused("profile-declaration-layout", declaredText.error);
          // Resolve the parent before writing: scratch HOME/state do not make source paths safe.
          yield* fs.makeDirectory(path.dirname(file), { recursive: true });
          const parent = yield* fs.realPath(path.dirname(file));
          if (parent !== sourcePath && parent.startsWith(`${sourcePath}${path.sep}`) === false)
            return refused(
              "profile-path-outside-source",
              "The profile directory resolves outside its owning source.",
            );
          const temporary = yield* fs.makeTempFileScoped({
            directory: parent,
            prefix: ".profile-",
          });
          yield* fs.writeFileString(temporary, `${Yaml.stringify(profile).trimEnd()}\n`);
          yield* fs.chmod(
            temporary,
            existing === undefined ? 0o644 : (yield* fs.stat(file)).mode & 0o777,
          );
          const staged =
            existing === undefined
              ? yield* fs.makeTempFileScoped({ directory: sourcePath, prefix: ".declaration-" })
              : undefined;
          if (staged !== undefined) {
            yield* fs.writeFileString(staged, declaredText.text ?? declarationBefore);
            yield* fs.chmod(staged, (yield* fs.stat(declarationFile)).mode & 0o777);
          }
          if ((yield* readDeclarationText(sourcePath)) !== declarationBefore)
            return conflicted("The source declaration changed during save.");
          if (
            profileBefore === undefined
              ? yield* fs.exists(file)
              : (yield* fs.readFileString(file)) !== profileBefore
          )
            return conflicted("The profile changed during save.");
          yield* fs.rename(temporary, file);
          if (staged !== undefined) yield* fs.rename(staged, declarationFile);
          return { saved: true, report };
        }),
      );
    },
    (acquired) => {
      return acquired._tag === "Success"
        ? acquired.success.release.pipe(Effect.orDie)
        : Effect.void;
    },
  );
});
