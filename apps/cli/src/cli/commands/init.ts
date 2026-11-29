import { Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";
import { toolIds, type ToolId } from "../../domain/tools/tools.ts";
import { handle } from "./invocation-receiver.ts";
import { decodeAdapters, repeatableAdapterFlag } from "./adapter.ts";

/** One repeatable machine setup, written at once: state, agents and their user links. */
export const initCommand = Command.make(
  "init",
  {
    adapters: repeatableAdapterFlag(
      "Enable this agent instead of the detected ones; repeatable. It never disables an enabled one",
    ),
    // `Flag.optional` keeps the repeatable flag documented as optional.
    tools: Flag.optional(Flag.Literals("tool", toolIds).pipe(Flag.atLeast(0))).pipe(
      // Coverage skip: Flag.atLeast(0) always yields a list, so the empty fallback never runs.
      /* v8 ignore next -- @preserve */
      Flag.map((values) => Option.getOrElse(values, (): ReadonlyArray<ToolId> => [])),
      Flag.withDescription(
        "Switch this tool on instead of the detected ones, which are docs when the docs reader is installed; repeatable. It never switches one off",
      ),
    ),
  },
  handle(
    "init",
    Effect.fnUntraced(function* ({ adapters, tools }) {
      return {
        _tag: "init",
        ...(adapters.length === 0 ? {} : { adapters: yield* decodeAdapters(adapters) }),
        ...(tools.length === 0 ? {} : { tools: toolIds.filter((tool) => tools.includes(tool)) }),
      };
    }),
  ),
).pipe(
  Command.withDescription(
    "Set up this machine and say what was written: the state, the agents found in your home (~/.claude, ~/.cline or ~/Documents/Cline, ~/.codex or ~/.agents, ~/.copilot, ~/.cursor, ~/.gemini, ~/.config/opencode, ~/.pi) and their user links, which are the built-in skills on a new machine, and the tools it switches on: docs when the docs reader is installed. Hand-made entries are listed and left alone. Safe to repeat, and the one step after an upgrade",
  ),
  Command.withExamples([
    { command: "tack init" },
    { command: "tack init --adapter claude --adapter cursor" },
    { command: "tack init --tool docs --tool scripts" },
  ]),
);
