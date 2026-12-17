/**
 * The reader engine's ties to the processes and sockets around it: the bridge from a dev-server
 * request to the reader API, the port to serve on, the watcher process and the typed refusal of a
 * start.
 */
import type { EventEmitter } from "node:events";
import type { IncomingMessage } from "node:http";
import { createServer } from "node:net";
import type { Duplex } from "node:stream";
import { ReaderEngineStartError } from "@tackup/definitions";
import { Effect, Latch, Queue, Schema } from "effect";
import { ReaderConfigurationError } from "./config.ts";
import { readerProcesses } from "./host.ts";
import { readerEntry } from "./reader-files.ts";
import { acceptsOrigin, fromThisMachine } from "./routes.ts";
import { ReaderPortInUseError, readerStartupError } from "./startup-error.ts";

// Coverage skip: this module only runs in the reader engine processes, which the reader's server
// tests start; the coverage of the test process does not see it.
/* v8 ignore start -- @preserve */

/** What the watcher reports to the engine: it watches, a path changed, or a root cannot be watched. */
const WatcherMessageSchema = Schema.Union([
  Schema.Struct({ type: Schema.Literal("watching") }),
  Schema.Struct({ type: Schema.Literal("change"), path: Schema.String }),
  Schema.Struct({
    type: Schema.Literal("unavailable"),
    root: Schema.String,
    message: Schema.String,
  }),
]);

/** One message of the watcher. */
export type WatcherMessage = typeof WatcherMessageSchema.Type;

/** Hands a dev-server request to the reader API as a standard request, streaming any body. */
export function apiRequest(req: IncomingMessage, url: string): Request {
  const headers = new Headers(
    Object.entries(req.headers).flatMap(([name, value]) =>
      value === undefined
        ? []
        : (Array.isArray(value) ? value : [value]).map((item) => [name, item]),
    ),
  );
  const method = req.method ?? "GET";
  return new Request(new URL(req.url ?? "/", url), {
    method,
    headers,
    ...(method === "GET" || method === "HEAD" ? {} : { body: bodyStream(req), duplex: "half" }),
  });
}
/** Streams a request body on demand, so the reader API can stop reading an oversized request. */
function bodyStream(req: IncomingMessage): ReadableStream<Uint8Array> {
  const chunks: AsyncIterator<Buffer> = req[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await chunks.next();
      if (next.done === true) controller.close();
      else controller.enqueue(next.value);
    },
    async cancel() {
      await chunks.return?.();
    },
  });
}

/**
 * Puts the reader's own checks in front of the socket upgrades a server already answers, such as
 * Rsbuild's hot-update socket: an upgrade sent from another site's page, or naming a host other
 * than this machine, is refused with a 403 before any listener sees it, as the reader's HTTP
 * routes refuse it. Call it once the server has added its upgrade listeners; a server Rsbuild did
 * not start, in middleware mode, is `null` and has none.
 */
export function guardUpgrades(server: EventEmitter | null): void {
  if (server === null) return;
  const listeners = server.listeners("upgrade");
  server.removeAllListeners("upgrade");
  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (
      acceptsOrigin(req.headers.origin) === false ||
      fromThisMachine(req.headers.host ?? "") === false
    ) {
      socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      return;
    }
    listeners.forEach((listener) => Reflect.apply(listener, server, [req, socket, head]));
  });
}

/** The signals that stop the engine: from its parent, or from the terminal its parent runs in. */
export const stopSignals = ["SIGTERM", "SIGINT", "SIGHUP"] as const;

/**
 * Starts a dev server without the stop-signal listeners it adds. Rsbuild's end the process as soon
 * as its own server has closed, which cuts the engine's cleanup short; the engine closes that
 * server itself.
 */
export async function withoutSignalListeners<A>(start: () => Promise<A>): Promise<A> {
  const before = new Map(stopSignals.map((signal) => [signal, process.listeners(signal)]));
  const started = await start();
  stopSignals.forEach((signal) =>
    process
      .listeners(signal)
      .filter((listener) => before.get(signal)?.includes(listener) === false)
      .forEach((listener) => process.off(signal, listener)),
  );
  return started;
}

/** The port to serve on: the one asked for, or a free one for 0. */
export const portFor = (requested: number) =>
  requested !== 0
    ? Effect.succeed(requested)
    : Effect.callback<number, Error>((resume) => {
        const reservation = createServer();
        reservation.on("error", (error) => resume(Effect.fail(error)));
        reservation.listen(0, "127.0.0.1", () => {
          const address = reservation.address();
          const port = address !== null && typeof address !== "string" ? address.port : 0;
          reservation.close(() => resume(Effect.succeed(port)));
        });
      });

/**
 * Watches every root from a separate process, which the dev server's own watchers cannot disturb
 * (see `watcher.ts`), and offers each saved path to `changes`. Succeeds once saves are reported, or
 * once the watcher has stopped; closing the scope ends the watcher.
 */
export const watchRoots = (
  roots: ReadonlyArray<string>,
  sentinel: string,
  changes: Queue.Queue<string>,
  log: (line: string) => void,
) =>
  Effect.gen(function* () {
    const watching = yield* Latch.make(false);
    const stopping = { value: false };
    const watcher = yield* Effect.acquireRelease(
      Effect.sync(() =>
        readerProcesses.spawn({
          cmd: [
            process.execPath,
            readerEntry("watcher"),
            JSON.stringify({ roots: [...new Set(roots)], sentinel }),
          ],
          env: process.env,
          stdin: "ignore",
          stdout: "inherit",
          stderr: "inherit",
          ipc(raw) {
            const decoded = Schema.decodeUnknownOption(WatcherMessageSchema)(raw);
            if (decoded._tag === "None") return;
            const message = decoded.value;
            if (message.type === "watching") watching.openUnsafe();
            else if (message.type === "unavailable")
              log(`Reader watcher for ${message.root} is unavailable: ${message.message}`);
            else Queue.offerUnsafe(changes, message.path);
          },
        }),
      ),
      (process_) =>
        Effect.promise(async () => {
          stopping.value = true;
          process_.kill();
          await process_.exited;
        }),
    );
    void watcher.exited.then((code) => {
      if (stopping.value === false)
        log(`Reader watcher stopped (exit ${code}); saved changes no longer reload.`);
      watching.openUnsafe();
    });
    yield* watching.await;
  });

/** The typed refusal of a start, with the failure itself logged when it is not one of the known kinds. */
export const startError = (error: unknown, port: number, log: (line: string) => void) => {
  const failure = readerStartupError(error, port);
  if (failure instanceof ReaderPortInUseError)
    return new ReaderEngineStartError({ kind: "port-in-use", message: failure.message, port });
  if (failure instanceof ReaderConfigurationError)
    return new ReaderEngineStartError({ kind: "configuration", message: failure.message });
  log(failure instanceof Error ? (failure.stack ?? failure.message) : String(failure));
  return new ReaderEngineStartError({
    kind: "engine",
    message: failure instanceof Error ? failure.message : String(failure),
  });
};
/* v8 ignore stop -- @preserve */
