import { Context, Effect } from "effect";
import type { Command } from "effect/cli";
import type { Invocation, ParsedInvocation } from "./model.ts";
import { rootCommand } from "./root-command.ts";

type InvocationReceiverService = {
  readonly receive: (parsed: ParsedInvocation) => Effect.Effect<void>;
};

/** Receives one parsed invocation without coupling command declarations to the host. */
export class InvocationReceiver extends Context.Service<
  InvocationReceiver,
  InvocationReceiverService
>()("tack/cli/cli/commands/invocation-receiver/InvocationReceiver") {}

/**
 * Sends one command's request, beside the root transport settings, to the parser receiver. The
 * command builder calls it once the spec's `decode` accepted the parsed grammar.
 */
export const receive = Effect.fnUntraced(function* (
  invocation: Invocation,
  afterTerminator?: ParsedInvocation["afterTerminator"],
): Effect.fn.Return<void, never, InvocationReceiver | Command.CommandContext<"tack">> {
  const { stateDirectory } = yield* rootCommand;
  const receiver = yield* InvocationReceiver;
  yield* receiver.receive({
    invocation,
    ...(stateDirectory === undefined ? {} : { stateDirectory }),
    ...(afterTerminator === undefined ? {} : { afterTerminator }),
  });
});
