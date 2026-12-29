import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, PlatformError } from "effect";
import { Source } from "./source.ts";
import { builtInSources } from "../../release.ts";
import { currentVersionReport } from "../../version.ts";
import { sourceLayer, SourceLive } from "./source-live.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";

const configuredSources = (fs: FileSystem.FileSystem) =>
  Effect.gen(function* () {
    return yield* (yield* Source).builtInSources;
  }).pipe(Effect.provide(SourceLive), Effect.provideService(FileSystem.FileSystem, fs));

it.layer(LiveTestLayer)("built-in source adapter", (sourceIt) => {
  sourceIt.effect("uses the canonical bundled directory returned by the filesystem", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const sources = yield* configuredSources({
        ...fs,
        realPath: () => Effect.succeed("/verified/builtins"),
      });
      expect(sources).toEqual(
        builtInSources().map((source) => ({
          ...source,
          canonicalPath: "/verified/builtins",
        })),
      );
    }),
  );

  sourceIt.effect("keeps missing bundled locations available for source health diagnostics", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const sources = yield* configuredSources({
        ...fs,
        realPath: () =>
          Effect.fail(
            PlatformError.badArgument({ module: "builtin-source-test", method: "realPath" }),
          ),
      });
      expect(sources).toEqual(builtInSources());
    }),
  );

  sourceIt.effect(
    "copies the built-ins only when they are read, and names the folder it cannot",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped());
        const copies = path.join(root, "builtins");
        const source = yield* Source.pipe(Effect.provide(sourceLayer(copies)));
        expect(yield* fs.exists(copies)).toBe(false);

        yield* fs.writeFileString(copies, "");
        const failure = yield* Effect.flip(source.builtInSources);
        expect(failure).toMatchObject({
          _tag: "BuiltInCopyError",
          path: copies,
          message: expect.stringContaining(`could not copy its built-in skills into ${copies}: `),
        });

        yield* fs.remove(copies);
        const [core] = yield* Source.pipe(
          Effect.flatMap(({ builtInSources: located }) => located),
          Effect.provide(sourceLayer(copies)),
        );
        expect(core?.canonicalPath).toBe(path.join(copies, currentVersionReport().stamp));
      }),
  );
});
