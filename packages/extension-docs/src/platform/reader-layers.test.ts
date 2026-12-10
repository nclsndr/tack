import { fileURLToPath } from "node:url";
import { expect, it } from "@effect/vitest";
import { vi } from "vitest";
import { scratchFolder } from "@tackup/test-kit/folders";
import { readerEngine } from "@tackup/docs/server";
import { Effect } from "effect";
import { Reader } from "../services/reader.ts";
import { ReaderCorpus } from "../services/reader-corpus.ts";
import { ReaderCorpusLive, readerLayer } from "./reader-layers.ts";

it.effect("starts the reader through its engine contract, and ends it with the scope", () =>
  Effect.gen(function* () {
    const { root } = yield* Effect.acquireRelease(
      Effect.promise(() => scratchFolder()),
      (folder) => Effect.promise(folder.remove),
    );
    const entry = readerEngine.entry;
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        readerEngine.entry = fileURLToPath(
          new URL("../../../docs/fixtures/engine/scripted-engine.ts", import.meta.url),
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
    ).pipe(Effect.provide(readerLayer("0.0.0")));
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:0\/\?generated=/);
  }).pipe(Effect.scoped),
);

vi.mock(import("@tackup/docs/corpus"), async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, loadProjectForSearch: vi.fn(actual.loadProjectForSearch) };
});

it.effect("loads a project's docs from the reader cache it is given", () =>
  Effect.gen(function* () {
    const { loadProjectForSearch } = yield* Effect.promise(() => import("@tackup/docs/corpus"));
    const input = {
      project: { name: "docs", root: "/Users/ada/code/app" },
      resources: [],
      issues: [],
    };

    yield* (yield* ReaderCorpus).loadProject(input, "/Users/ada/.tack/cache/reader/docs-0");

    expect(loadProjectForSearch).toHaveBeenCalledWith(
      input,
      "/Users/ada/.tack/cache/reader/docs-0",
    );
  }).pipe(Effect.provide(ReaderCorpusLive)),
);
