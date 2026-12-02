import { Effect, Exit, Scope } from "effect";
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
