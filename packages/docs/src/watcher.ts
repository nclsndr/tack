/**
 * Watches the reader's roots from a process of its own and reports each saved change to the engine
 * that spawned it.
 *
 * On macOS, Bun serves every recursive watch of a process from one FSEvents stream and rebuilds that
 * stream whenever a watcher opens or closes, losing changes saved meanwhile. The dev server opens and
 * closes its own watchers as it compiles pages, so a watcher sharing its process could miss saves.
 * This process opens its watchers once and never again.
 */
import { watch } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Effect, Latch, Schedule, Schema } from "effect";
import type { WatcherMessage } from "./engine-process.ts";

// Coverage skip: this module only runs as the watcher process the engine starts.
/* v8 ignore start -- @preserve */
const WatcherOptionsSchema = Schema.Struct({
  roots: Schema.Array(Schema.String),
  sentinel: Schema.String,
});

const report = (message: WatcherMessage) => process.send?.(message);

/** Opens one recursive watch, reporting a root it cannot watch instead of stopping. */
function watchRoot(root: string, changed: (filename: string) => void): boolean {
  try {
    const watcher = watch(root, { recursive: true }, (_event, filename) => {
      if (filename !== null) changed(filename);
    });
    watcher.on("error", (error) => report({ type: "unavailable", root, message: error.message }));
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report({ type: "unavailable", root, message });
    return false;
  }
}

const program = Effect.gen(function* () {
  const options = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(WatcherOptionsSchema))(
    process.argv[2] ?? "{}",
  );
  options.roots.forEach((root) =>
    watchRoot(root, (filename) => report({ type: "change", path: resolve(root, filename) })),
  );
  // A recursive watch starts delivering a moment after `watch` returns. The sentinel watcher opens
  // last, so its first event comes from the stream that covers every root: from then on no save is
  // lost. It touches the sentinel until that first event arrives.
  yield* Effect.promise(() => mkdir(options.sentinel, { recursive: true }));
  const delivering = yield* Latch.make(false);
  if (watchRoot(options.sentinel, () => delivering.openUnsafe()) === true) {
    const touch = Effect.promise(() =>
      writeFile(join(options.sentinel, "touch"), String(Date.now())),
    );
    yield* touch.pipe(
      Effect.repeat(Schedule.spaced("50 millis")),
      Effect.raceFirst(delivering.await),
    );
  }
  report({ type: "watching" });
});

process.on("disconnect", () => process.exit(0));
Effect.runFork(program).addObserver((exit) => {
  if (exit._tag === "Failure") {
    console.error(String(exit.cause));
    process.exit(1);
  }
});
/* v8 ignore stop -- @preserve */
