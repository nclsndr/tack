import { fileURLToPath } from "node:url";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "@effect/vitest";
import { readerEngine } from "@tackup/reader/server";
import { Effect } from "effect";
import { Reader } from "@tackup/extension-docs/services/reader";
import { ReaderLive } from "./reader-layers.ts";

it.effect("starts the reader through its engine contract, and ends it with the scope", () =>
  Effect.gen(function* () {
    const root = yield* Effect.acquireRelease(
      Effect.promise(() => mkdtemp(join(tmpdir(), "tack-reader-layer-"))),
      (path) => Effect.promise(() => rm(path, { recursive: true, force: true })),
    );
    const entry = readerEngine.entry;
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        readerEngine.entry = fileURLToPath(
          new URL(
            "../../../../packages/reader/fixtures/engine/scripted-engine.ts",
            import.meta.url,
          ),
        );
      }),
      () => Effect.sync(() => (readerEngine.entry = entry)),
    );
    const url = yield* Effect.scoped(
      Effect.gen(function* () {
        const reader = yield* Reader;
        const session = yield* reader.start({
          input: { project: { name: "docs", root }, resources: [], issues: [] },
          port: 0,
          open: false,
        });
        return session.url;
      }),
    ).pipe(Effect.provide(ReaderLive));
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:0\/\?theme=/);
  }).pipe(Effect.scoped),
);
