import { Effect, Exit, Scope } from "effect";
import { readerEndpoints } from "./protocol/endpoints.ts";
import { startReader, type ReaderOptions } from "./server.ts";

/**
 * Starts a reader in a scope of its own and hands its session to a Promise-based test: `close`
 * closes that scope, once however often it is called, and `closed` settles once the engine has
 * ended, rejecting when it stopped on its own.
 */
export const runReader = async (options: ReaderOptions) => {
  const scope = Effect.runSync(Scope.make());
  const session = await Effect.runPromise(
    startReader(options).pipe(
      Scope.provide(scope),
      Effect.onError((cause) => Scope.close(scope, Exit.failCause(cause))),
    ),
  );
  const closing = Promise.withResolvers<void>();
  const closed = Promise.race([Effect.runPromise(session.closed), closing.promise]);
  let close: Promise<void> | undefined;
  return {
    url: session.url,
    // Resolves once `closed` has settled, so a test that awaits it sees the engine ended.
    close: () =>
      (close ??= Effect.runPromise(Scope.close(scope, Exit.void)).then(() => {
        closing.resolve();
        return closed.catch(() => undefined);
      })),
    closed,
  };
};

/** One named server-sent event of the reader's stream. */
type ReaderEvent = { readonly event: string; readonly data: string };

/**
 * Opens the reader's event stream as a browser tab does. `status` is the stream's HTTP status,
 * `next` the next named event (buffered or awaited), and `close` ends the stream.
 */
export function readerEvents(url: string) {
  const controller = new AbortController();
  const buffered: ReaderEvent[] = [];
  const waiting: ((event: ReaderEvent) => void)[] = [];
  const opened = fetch(url + readerEndpoints.events, { signal: controller.signal });
  const deliver = (event: ReaderEvent) => {
    const resolve = waiting.shift();
    if (resolve === undefined) buffered.push(event);
    else resolve(event);
  };
  void (async () => {
    const response = await opened;
    if (response.body === null) return;
    const decoder = new TextDecoder();
    let text = "";
    for await (const chunk of response.body) {
      text += decoder.decode(chunk, { stream: true });
      let end = text.indexOf("\n\n");
      while (end !== -1) {
        const message = text.slice(0, end);
        text = text.slice(end + 2);
        // A comment line (the heartbeat) names no event.
        const event = /^event: (.+)$/m.exec(message)?.[1];
        if (event !== undefined) deliver({ event, data: /^data: (.*)$/m.exec(message)?.[1] ?? "" });
        end = text.indexOf("\n\n");
      }
    }
  })().catch(() => undefined);
  return {
    status: opened.then((response) => response.status),
    next: () =>
      new Promise<ReaderEvent>((resolve) => {
        const first = buffered.shift();
        if (first === undefined) waiting.push(resolve);
        else resolve(first);
      }),
    close: () => controller.abort(),
  };
}
