import { defineCommand } from "@tackup/definitions";
import { Effect } from "effect";
import { InitApplicationSchema, InitPlanSchema } from "../../domain/setup/machine-init-schema.ts";
import type { AgentAdapterId } from "../../domain/agents/agent-adapter-schema.ts";
import { decodeAdapters, repeatableAdapterFlag } from "./adapter.ts";

/** What `init` receives: the adapters `--adapter` named, replacing detection; absent when none was. */
type InitRequest = { readonly adapters?: ReadonlyArray<AgentAdapterId> };

/** `tack init`: one repeatable machine setup, written at once: state, agents and their user links. */
export const init = defineCommand({
  tag: "init",
  owner: "core",
  grammar: {
    adapters: repeatableAdapterFlag(
      "Enable this agent instead of the detected ones; repeatable. It never disables an enabled one",
    ),
  },
  decode: ({ adapters }) =>
    adapters.length === 0
      ? Effect.succeed<InitRequest>({})
      : decodeAdapters(adapters).pipe(
          Effect.map((decoded): InitRequest => ({ adapters: decoded })),
        ),
  // It writes at once and reports what it planned beside what it applied.
  writes: "builtin-links",
  userTarget: "always",
  stable: true,
  payloads: { plan: InitPlanSchema, applied: InitApplicationSchema },
  help: {
    row: {
      group: "set-up",
      usage: "init [--adapter <adapter>]...",
      summary: "set up this machine: state, agents and the built-in skills; rerun after an upgrade",
    },
    description:
      "Set up this machine and say what was written: the state, the agents found in your home (~/.claude, ~/.cline or ~/Documents/Cline, ~/.codex or ~/.agents, ~/.copilot, ~/.cursor, ~/.gemini, ~/.config/opencode, ~/.pi) and their user links, which are the built-in skills on a new machine. Hand-made entries are listed and left alone. Safe to repeat, and the one step after an upgrade",
    examples: [
      { command: "tack init" },
      { command: "tack init --adapter claude --adapter cursor" },
    ],
  },
});
