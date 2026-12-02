import { Effect, FileSystem, Layer, Path } from "effect";
import { SecureRandom } from "effect/crypto";
import { builtInSource, extensionBuiltInSources } from "../../release.ts";
import { makeSourceService, Source } from "./source.ts";

/** Provides source inspection and registration identities over live platform services. */
export const SourceLive = Layer.effect(
  Source,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    // The core's built-in source comes first: guides read it.
    const builtIns = yield* Effect.forEach([builtInSource, ...extensionBuiltInSources], (source) =>
      fs.realPath(source.canonicalPath).pipe(
        Effect.catch(() => Effect.succeed(source.canonicalPath)),
        Effect.map((canonicalPath) => ({ ...source, canonicalPath })),
      ),
    );
    return makeSourceService(yield* SecureRandom.SecureRandom, fs, yield* Path.Path, builtIns);
  }),
);
