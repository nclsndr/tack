import { Effect, FileSystem, type PlatformError } from "effect";

/**
 * Replaces a file's content through a staged file beside it, renamed over it, so a reader never
 * sees a half-written file. `mode` sets the staged file's permissions before the rename. When a
 * step fails, the staged file is removed and the failure is returned.
 */
export const writeFileStaged = Effect.fnUntraced(function* (
  filePath: string,
  text: string,
  mode?: number,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const staging = `${filePath}.tack-new`;
  yield* Effect.gen(function* () {
    yield* fileSystem.writeFileString(staging, text);
    if (mode !== undefined) yield* fileSystem.chmod(staging, mode);
    yield* fileSystem.rename(staging, filePath);
  }).pipe(Effect.onError(() => fileSystem.remove(staging, { force: true }).pipe(Effect.ignore)));
});

/** A folder with its symbolic links resolved, or as it was named when they cannot be. */
export const resolvedFolder = Effect.fnUntraced(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  return yield* fileSystem.realPath(folder).pipe(Effect.orElseSucceed(() => folder));
});

/**
 * The operator's home folder with its symbolic links resolved, as project roots are, so the two
 * compare. An empty `HOME` names no folder, so it is as unknown as an unset one.
 */
export const canonicalHome = Effect.fnUntraced(function* (home: string | undefined) {
  return home === undefined || home.length === 0 ? undefined : yield* resolvedFolder(home);
});

/** What one failed filesystem call touched and why it failed, in terms an operator can act on. */
export type FileAccessFailure = {
  /** The path the call named, or the caller's own path when the call reported none. */
  readonly path: string;
  /** The platform's reason, such as `NotFound` or `PermissionDenied`. */
  readonly reason: string;
  /** The filesystem call that failed, such as `stat` or `writeFile`. */
  readonly operation: string;
  /** The reason as a clause that completes "… cannot be read:". */
  readonly explanation: string;
};

const explanations: { readonly [reason: string]: string } = {
  AlreadyExists: "it already exists",
  BadArgument: "the path is not valid",
  Busy: "it is busy",
  NotFound: "it does not exist",
  PermissionDenied: "permission is denied",
};

/**
 * Reads the path, reason and failed call out of a raw filesystem failure, so a feature can report
 * it as its own typed error instead of letting it reach the host as an internal failure.
 */
export const fileAccessFailure = (
  error: PlatformError.PlatformError,
  fallbackPath: string,
): FileAccessFailure => {
  const reason = error.reason;
  const named =
    reason._tag === "BadArgument" || reason.pathOrDescriptor === undefined
      ? undefined
      : String(reason.pathOrDescriptor);
  return {
    path: named ?? fallbackPath,
    reason: reason._tag,
    operation: reason.method,
    explanation:
      explanations[reason._tag] ??
      (reason.description === undefined || reason.description.length === 0
        ? `the system reported ${reason._tag}`
        : reason.description),
  };
};
