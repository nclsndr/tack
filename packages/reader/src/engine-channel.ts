/**
 * The transport of `ReaderEngineRpcs`: the IPC channel of the one engine process a session starts.
 * The parent side is an RPC client protocol that fails every pending call once the engine exits;
 * the engine side is a worker runner platform over its own process's channel. The same code runs
 * under Node and under Bun, whose `node:child_process` IPC both speak JSON.
 *
 * Effect's worker client keeps a pool and spawns a worker again after one fails. A session must end
 * with its engine instead, so the parent side is a protocol of its own over a single child.
 */
import type { ChildProcess } from "node:child_process";
import { Cause, Deferred, Effect, Exit, Fiber, Layer, Schema, Scope } from "effect";
import { RpcClient, RpcClientError, type RpcMessage, type RpcSerialization } from "effect/rpc";
import { WorkerError, WorkerRunner } from "effect/workers";

/** What the engine sends: `[0]` once it listens, then `[1, message]` for each RPC message. */
type EngineFrame = readonly [ready: 0] | readonly [data: 1, unknown];

const isFrame = (value: unknown): value is EngineFrame =>
  Array.isArray(value) && (value[0] === 0 || (value[0] === 1 && value.length === 2));

/** Whether an RPC message from the engine has the envelope the client routes on. */
const isServerMessage = (value: unknown): value is RpcMessage.FromServerEncoded =>
  typeof value === "object" && value !== null && "_tag" in value && typeof value._tag === "string";

/** Fails every pending call with the reason the channel ended. */
const channelError = (message: string, cause?: unknown) =>
  new RpcClientError.RpcClientError({
    reason: new RpcClientError.RpcClientDefect({ message, cause }),
  });

/**
 * An RPC client protocol over the IPC channel of `child`. Requests wait until the engine listens.
 * Once the engine exits, every pending call fails with an `RpcClientError` that names its exit.
 */
export const engineClientProtocol = (child: ChildProcess) =>
  RpcClient.Protocol.make(
    Effect.fnUntraced(function* (writeResponse, clientIds) {
      const listening = yield* Deferred.make<void, RpcClientError.RpcClientError>();
      const run = Effect.runForkWith(yield* Effect.context());
      const broadcast = (response: RpcMessage.FromServerEncoded) =>
        Effect.forEach(clientIds, (clientId) => writeResponse(clientId, response), {
          discard: true,
        });
      const onMessage = (frame: unknown) => {
        if (isFrame(frame) === false) return;
        if (frame[0] === 0) {
          Deferred.doneUnsafe(listening, Exit.void);
          return;
        }
        if (isServerMessage(frame[1]) === true) run(broadcast(frame[1]));
      };
      const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
        const error = channelError(
          `Reader engine stopped (${signal === null ? `exit ${code ?? 0}` : signal}).`,
        );
        Deferred.doneUnsafe(listening, Exit.fail(error));
        run(broadcast({ _tag: "ClientProtocolError", error }));
      };
      child.on("message", onMessage);
      child.once("exit", onExit);
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          child.off("message", onMessage);
          child.off("exit", onExit);
        }),
      );
      return {
        send: (_clientId: number, request: RpcMessage.FromClientEncoded) =>
          Deferred.await(listening).pipe(
            Effect.flatMap(() =>
              Effect.try({
                try: () => {
                  child.send(request);
                },
                // Coverage skip: only an engine that exits between its readiness and this send closes it.
                /* v8 ignore next -- @preserve */
                catch: (cause) => channelError("The reader engine channel is closed.", cause),
              }),
            ),
          ),
        supportsAck: true,
        supportsTransferables: false,
        codecFor: Schema.toCodecJson satisfies RpcSerialization.CodecFor,
      };
    }),
  );

/**
 * The worker runner platform of the engine process: requests arrive on its IPC channel and answers
 * leave on it. It says it listens once the handler is registered, and ends when the parent goes.
 */
// Coverage skip: this platform runs only in the engine process, which the reader's tests start; the
// coverage of the test process does not see it.
/* v8 ignore start -- @preserve */
export const engineRunnerPlatform = Layer.succeed(WorkerRunner.WorkerRunnerPlatform, {
  start: <O, I>() =>
    Effect.gen(function* () {
      const send = process.send?.bind(process);
      if (send === undefined)
        return yield* new WorkerError.WorkerError({
          reason: new WorkerError.WorkerSpawnError({ message: "The engine has no IPC channel." }),
        });
      const sendUnsafe = (_portId: number, message: O) => {
        send([1, message] satisfies EngineFrame);
      };
      const run = <A, E, R>(
        handler: (portId: number, message: I) => Effect.Effect<A, E, R> | void,
      ) =>
        Effect.scopedWith((scope) =>
          Effect.gen(function* () {
            const closed = yield* Deferred.make<void, WorkerError.WorkerError>();
            const services = yield* Effect.context<R>();
            const fork = Effect.runForkWith(services);
            const track = Fiber.runIn(scope);
            const onMessage = (message: unknown) => {
              // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The RPC server decodes each request against its schema.
              const result = handler(0, message as I);
              if (Effect.isEffect(result) === false) return;
              const fiber = fork(result);
              fiber.addObserver((exit) => {
                if (exit._tag === "Failure" && Cause.hasInterruptsOnly(exit.cause) === false)
                  fork(
                    Effect.logError("The reader engine could not handle a request.", exit.cause),
                  );
              });
              track(fiber);
            };
            const onDisconnect = () => Deferred.doneUnsafe(closed, Exit.void);
            const onError = (cause: unknown) =>
              Deferred.doneUnsafe(
                closed,
                Exit.fail(
                  new WorkerError.WorkerError({
                    reason: new WorkerError.WorkerReceiveError({
                      message: "The reader engine channel failed.",
                      cause,
                    }),
                  }),
                ),
              );
            yield* Scope.addFinalizer(
              scope,
              Effect.sync(() => {
                process.off("message", onMessage);
                process.off("disconnect", onDisconnect);
                process.off("error", onError);
              }),
            );
            process.on("message", onMessage);
            process.once("disconnect", onDisconnect);
            process.on("error", onError);
            send([0] satisfies EngineFrame);
            return yield* Deferred.await(closed);
          }),
        );
      const runner: WorkerRunner.WorkerRunner<O, I> = {
        run,
        send: (portId, message) => Effect.sync(() => sendUnsafe(portId, message)),
        sendUnsafe,
      };
      return runner;
    }),
});
/* v8 ignore stop -- @preserve */
