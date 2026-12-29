import { Effect, FileSystem, Layer, Path } from "effect";
import { SecureRandom } from "effect/crypto";
import { builtInCopies, builtInSources } from "../../release.ts";
import { BuiltInCopyError, makeSourceService, Source } from "./source.ts";

/** Where the built-in sources are, copied into `copies` first when the run keeps copies. */
const locatedBuiltIns = (copies: string | undefined) =>
  copies === undefined
    ? Effect.sync(() => builtInSources(copies))
    : Effect.try({
        try: () => builtInSources(copies),
        catch: (cause) =>
          new BuiltInCopyError({
            code: "builtin-copy-failed",
            message: `Tack could not copy its built-in skills into ${copies}: ${String(cause)}. Make it a folder Tack can write to, or set TACK_BUILTINS_DIR to another folder.`,
            path: copies,
          }),
      });

/**
 * Provides source inspection and registration identities over live platform services. The built-in
 * sources are located once, the first time they are read, so a run that reads none, such as
 * `--version`, works where the copy cannot be made.
 */
export const sourceLayer = (copies: string | undefined) =>
  Layer.effect(
    Source,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const service = makeSourceService(yield* SecureRandom.SecureRandom, fs, yield* Path.Path);
      return Source.of({
        ...service,
        // The core's built-in source comes first: guides read it.
        builtInSources: yield* Effect.cached(
          Effect.flatMap(
            locatedBuiltIns(copies),
            Effect.forEach((source) =>
              fs.realPath(source.canonicalPath).pipe(
                Effect.catch(() => Effect.succeed(source.canonicalPath)),
                Effect.map((canonicalPath) => ({ ...source, canonicalPath })),
              ),
            ),
          ),
        ),
      });
    }),
  );

/** {@link sourceLayer} over the folder this run keeps its built-in copies in. */
export const SourceLive = sourceLayer(builtInCopies);
