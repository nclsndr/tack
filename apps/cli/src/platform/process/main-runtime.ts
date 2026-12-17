import { Runtime } from "effect";

/**
 * The signals that interrupt the CLI: Ctrl-C, a termination request, and a hang-up, which a
 * terminal sends when it closes.
 */
export const interruptSignals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/**
 * Drops what `output` cannot write to a terminal that has closed (`EIO`): unhandled, that error
 * would end the process before the finalizers the hang-up started have run. Any other error that no
 * one else handles goes back to the stream, where it ends the process as if this never listened.
 * @returns Takes the listener off again.
 */
const dropClosedTerminalOutput = (output: NodeJS.WriteStream) => {
  const onError = (error: Error) => {
    if ("code" in error && error.code === "EIO") return;
    if (output.listenerCount("error") > 1) return;
    output.off("error", onError);
    output.emit("error", error);
  };
  output.on("error", onError);
  return () => output.off("error", onError);
};

/**
 * Runs the CLI program as the process's main fiber and interrupts it on any of
 * {@link interruptSignals}, so its finalizers run before the process exits. An interrupted program
 * exits 130, as the default teardown reports it; a successful one leaves the exit to the event loop.
 */
export const runMain = Runtime.makeRunMain(({ fiber, teardown }) => {
  const interrupt = () => fiber.interruptUnsafe(fiber.id);
  const releases = [process.stdout, process.stderr].map(dropClosedTerminalOutput);
  fiber.addObserver((exit) => {
    interruptSignals.forEach((signal) => process.off(signal, interrupt));
    releases.forEach((release) => release());
    teardown(exit, (code) => {
      if (code !== 0) process.exit(code);
    });
  });
  interruptSignals.forEach((signal) => process.on(signal, interrupt));
});
