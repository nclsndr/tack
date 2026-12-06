import { defineCommand } from "@tackup/definitions";
import { Effect } from "effect";
import { InitApplicationSchema, InitPlanSchema } from "../../domain/setup/machine-init-schema.ts";
import type { AdapterId } from "../../domain/adapters/adapter-schema.ts";
import { decodeAdapters, repeatableAdapterFlag } from "./adapter.ts";

/** What `init` receives: the adapters `--adapter` named, with no detection; absent when none was. */
type InitRequest = { readonly adapters?: ReadonlyArray<AdapterId> };

/** `tack init`: one repeatable machine setup, written at once: state, adapters and their user links. */
export const init = defineCommand({
  tag: "init",
  owner: "core",
  grammar: {
    adapters: repeatableAdapterFlag(
      "Enable this adapter; repeatable. Init then looks for no other agent harness and disables none",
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
      summary:
        "set up this machine: state, adapters and the built-in skills; rerun after an upgrade",
    },
    description:
      "Set up the state, the adapters and their user links (the built-in skills), and report what was written. Without --adapter, a first setup enables the adapter of each agent harness whose home folder exists, such as ~/.claude; later runs only report new ones and name tack adapter enable. Hand-made entries are left alone. Safe to repeat; the one step after an upgrade",
    examples: [
      { command: "tack init --adapter claude --adapter cursor" },
      { command: "tack init" },
    ],
  },
});
