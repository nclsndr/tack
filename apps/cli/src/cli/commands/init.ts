import { defineCommand } from "@tackup/definitions";
import { Effect } from "effect";
import { InitApplicationSchema, InitPlanSchema } from "../../domain/setup/machine-init-schema.ts";
import type { AgentAdapterId } from "../../domain/agents/agent-adapter-schema.ts";
import { decodeAdapters, repeatableAdapterFlag } from "./adapter.ts";

/** What `init` receives: the adapters `--adapter` named, with no detection; absent when none was. */
type InitRequest = { readonly adapters?: ReadonlyArray<AgentAdapterId> };

/** `tack init`: one repeatable machine setup, written at once: state, agents and their user links. */
export const init = defineCommand({
  tag: "init",
  owner: "core",
  grammar: {
    adapters: repeatableAdapterFlag(
      "Enable this agent; repeatable. Init then looks for no other agent, and never disables an enabled one",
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
      "Set up this machine and say what was written: the state, the agents you name with --adapter and their user links, which are the built-in skills on a new machine. Without --adapter, a first setup enables the agents whose home folder exists (~/.claude, ~/.cline or ~/Documents/Cline, ~/.codex or ~/.agents, ~/.copilot, ~/.cursor, ~/.gemini, ~/.config/opencode, ~/.pi); once an agent is enabled, init only reports the others it finds and names tack adapter enable. Hand-made entries are listed and left alone. Safe to repeat, and the one step after an upgrade",
    examples: [
      { command: "tack init --adapter claude --adapter cursor" },
      { command: "tack init" },
    ],
  },
});
