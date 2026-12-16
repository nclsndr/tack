import { Deferred, Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { interruptSignals, runMain } from "./main-runtime.ts";

const listenersOf = () => interruptSignals.map((signal) => new Set(process.listeners(signal)));

/** Replaces `process.exit` for one test; the promise settles with the code it was asked for. */
const stubExit = () => {
  const exited = Promise.withResolvers<number | string | null | undefined>();
  const exit = vi.spyOn(process, "exit").mockImplementation((code) => {
    exited.resolve(code);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the stub returns where the real exit never does.
    return undefined as never;
  });
  return { exit, exited: exited.promise };
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("CLI main runtime", () => {
  it.each(interruptSignals)(
    "interrupts the main fiber on %s, runs its finalizers and exits 130",
    async (signal) => {
      const before = listenersOf();
      const { exited } = stubExit();
      const finalized = Promise.withResolvers<void>();
      runMain(Effect.never.pipe(Effect.onInterrupt(() => Effect.sync(() => finalized.resolve()))), {
        disableErrorReporting: true,
      });
      const added = interruptSignals.map((name, index) =>
        process.listeners(name).filter((listener) => before[index]?.has(listener) === false),
      );
      // One listener serves every interrupt signal.
      expect(added.map((listeners) => listeners.length)).toEqual(interruptSignals.map(() => 1));
      expect(new Set(added.flat()).size).toBe(1);
      process.emit(signal, signal);
      await finalized.promise;
      expect(await exited).toBe(130);
      expect(listenersOf()).toEqual(before);
    },
  );

  it.each(["stdout", "stderr"] as const)(
    "keeps running when %s is a terminal that closed, and fails on another error no one handles",
    async (name) => {
      const before = process[name].listeners("error");
      const { exited } = stubExit();
      runMain(Effect.never, { disableErrorReporting: true });
      const failure = (code: string) => Object.assign(new Error(`write ${code}`), { code });

      expect(() => process[name].emit("error", failure("EIO"))).not.toThrow();
      // Effect's output sink reports a broken pipe itself, without a trace.
      const handled = vi.fn();
      process[name].on("error", handled);
      expect(() => process[name].emit("error", failure("EPIPE"))).not.toThrow();
      expect(handled).toHaveBeenCalledOnce();
      process[name].off("error", handled);
      expect(() => process[name].emit("error", failure("EPIPE"))).toThrow("write EPIPE");

      process.emit("SIGHUP", "SIGHUP");
      expect(await exited).toBe(130);
      expect(process[name].listeners("error")).toEqual(before);
    },
  );

  it("leaves a successful program's exit to the event loop and detaches its listeners", async () => {
    const before = listenersOf();
    const { exit } = stubExit();
    const done = await Effect.runPromise(Deferred.make<void>());
    runMain(Deferred.succeed(done, undefined));
    await Effect.runPromise(Deferred.await(done));
    await vi.waitFor(() => expect(listenersOf()).toEqual(before));
    expect(exit).not.toHaveBeenCalled();
  });
});
