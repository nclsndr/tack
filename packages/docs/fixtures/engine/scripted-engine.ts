/**
 * A reader engine for the server's boundary tests: it serves `ReaderEngineRpcs` over the real IPC
 * channel and answers `Start` as `TACK_SCRIPTED_ENGINE` says, without building anything.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ReaderEngineRpcs, ReaderEngineStartError } from "@tackup/definitions";
import { Effect, Layer, Schema, Stream } from "effect";
import { RpcServer } from "effect/rpc";
import { engineRunnerPlatform } from "../../src/engine-channel.ts";

const ScriptSchema = Schema.Struct({
  /** What `Start` does: answer a URL, refuse with a kind, exit with code 3, or never answer. */
  start: Schema.Literals(["ready", "configuration", "port-in-use", "engine", "exit", "hang"]),
  /** Exit with this code this many milliseconds after answering a URL. */
  exitAfterReady: Schema.optionalKey(Schema.Struct({ code: Schema.Number, after: Schema.Number })),
  /** Send frames the parent must ignore before the real ones. */
  junk: Schema.optionalKey(Schema.Boolean),
  /** Ignore SIGTERM, so only SIGKILL ends it. */
  ignoreTerm: Schema.optionalKey(Schema.Boolean),
  /** Leave these files in the build cache, by relative path, as an engine killed in mid-write does. */
  halfWritten: Schema.optionalKey(Schema.Array(Schema.String)),
});
const script = Schema.decodeUnknownSync(Schema.fromJsonString(ScriptSchema))(
  process.env["TACK_SCRIPTED_ENGINE"] ?? '{"start":"ready"}',
);

process.stdout.write("engine output\n");
if (script.junk === true) {
  process.send?.("not a frame");
  process.send?.([1, 42]);
}
process.stderr.write("engine diagnostic\n");

const handlers = ReaderEngineRpcs.toLayer({
  Diagnostics: () => Stream.make("engine log line"),
  Reviews: () =>
    Stream.make({
      batch: "20261202T002655Z-abcdef",
      page: "/Users/ada/plan.mdx",
      comments: 2,
      answers: 1,
    }),
  Start: ({ port, generated, buildCache, reviews }) => {
    script.halfWritten?.forEach((path) => {
      mkdirSync(dirname(join(buildCache, path)), { recursive: true });
      writeFileSync(join(buildCache, path), '{"key":');
    });
    switch (script.start) {
      case "ready": {
        const exitAfter = script.exitAfterReady;
        if (exitAfter !== undefined)
          setTimeout(() => process.exit(exitAfter.code), exitAfter.after);
        return Effect.succeed({
          url: `http://127.0.0.1:${port}/?generated=${encodeURIComponent(generated)}${reviews === undefined ? "" : `&reviews=${encodeURIComponent(reviews)}`}`,
        });
      }
      case "exit":
        return Effect.sync(() => process.exit(3));
      case "hang":
        return Effect.never;
      default:
        return Effect.fail(
          new ReaderEngineStartError({
            kind: script.start,
            message: `Scripted ${script.start} refusal.`,
            ...(script.start === "port-in-use" ? { port } : {}),
          }),
        );
    }
  },
});

const main = Effect.runFork(
  Layer.launch(
    RpcServer.layer(ReaderEngineRpcs).pipe(
      Layer.provide(handlers),
      Layer.provide(RpcServer.layerProtocolWorkerRunner),
      Layer.provide(engineRunnerPlatform),
    ),
  ),
);
process.on("SIGTERM", () => {
  if (script.ignoreTerm !== true) main.interruptUnsafe();
});
main.addObserver(() => process.exit(0));
