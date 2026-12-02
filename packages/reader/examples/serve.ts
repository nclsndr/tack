/**
 * Serves the Atlas example docs set with the real reader, for development and screenshots:
 * `bun run reader:example [--port N]`. It prints the URL and stops on Ctrl-C.
 */
import { Cause, Effect, Exit } from "effect";
import { startReader } from "../src/server.ts";
import { exampleInput, examplePort } from "./example.ts";

const serve = Effect.scoped(
  Effect.gen(function* () {
    const reader = yield* startReader({
      input: exampleInput(),
      port: examplePort(process.argv.slice(2)),
      version: "example",
      open: false,
    });
    process.stdout.write(`Atlas example docs: ${reader.url}\n`);
    return yield* reader.closed;
  }),
);

const fiber = Effect.runFork(serve);
const stop = () => fiber.interruptUnsafe();
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
fiber.addObserver((exit) =>
  process.exit(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause) === false ? 1 : 0),
);
