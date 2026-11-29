import { Schema } from "effect";
import { HandMadeEntrySchema } from "../agents/hand-made-entry.ts";
import { AgentAdapterIdSchema } from "../agents/agent-adapter-schema.ts";
import { ToolIdSchema } from "../tools/tools.ts";
import { SyncApplicationSchema, SyncPlanSchema } from "../reconciliation/sync-schema.ts";

/** Whether one agent's home folder exists in the operator home. */
const AgentDetectionSchema = Schema.Struct({
  adapter: AgentAdapterIdSchema,
  home: Schema.String.annotate({
    description: "The folder looked for: the one found, else the first one Tack looks for.",
  }),
  found: Schema.Boolean,
});

/** One agent's detection; see {@link AgentDetectionSchema}. */
export type AgentDetection = typeof AgentDetectionSchema.Type;

/** What one `tack init` planned to write, from what it found on this machine. */
export const InitPlanSchema = Schema.Struct({
  kind: Schema.Literal("init-plan"),
  stateDirectory: Schema.String,
  state: Schema.Literals(["create", "exists"]).annotate({
    description:
      "create: the state and its .env were absent, so init creates them; exists: they are kept.",
  }),
  adapters: Schema.Struct({
    enabled: Schema.Array(AgentAdapterIdSchema).annotate({
      description: "The adapters enabled before init; init never disables one.",
    }),
    toEnable: Schema.Array(AgentAdapterIdSchema).annotate({
      description: "The adapters init enables in addition to the enabled ones.",
    }),
    detection: Schema.Array(AgentDetectionSchema).annotate({
      description: "Every adapter's home folder and whether it exists.",
    }),
    source: Schema.Literals(["detected", "requested"]).annotate({
      description:
        "detected: the adapters to enable are the agents whose home was found; requested: --adapter named them.",
    }),
  }),
  tools: Schema.Struct({
    enabled: Schema.Array(ToolIdSchema).annotate({
      description: "The tools switched on before init; init never switches one off.",
    }),
    toEnable: Schema.Array(ToolIdSchema).annotate({
      description: "The tools init switches on in addition to the ones on.",
    }),
    source: Schema.Literals(["detected", "requested"]).annotate({
      description:
        "detected: init switches docs on when the docs reader is installed; requested: --tool named the tools.",
    }),
    docsReader: Schema.Literals(["found", "missing"]).annotate({
      description: "Whether the docs reader that tack docs serve starts is installed.",
    }),
  }),
  user: SyncPlanSchema.annotate({
    description:
      "The plan tack sync --user makes once those adapters and tools are on: on a new machine, the built-in skills.",
  }),
  handMade: Schema.Array(HandMadeEntrySchema).annotate({
    description:
      "Entries in the agents' user skill and command folders that Tack has no record of. Init leaves them untouched.",
  }),
});

/** What `tack init` wrote, beside the plan it applied. */
export const InitApplicationSchema = Schema.Struct({
  kind: Schema.Literal("init-application"),
  state: Schema.Literals(["created", "existed"]),
  adaptersEnabled: Schema.Array(AgentAdapterIdSchema).annotate({
    description: "The adapters this run enabled; empty when none was added.",
  }),
  toolsEnabled: Schema.Array(ToolIdSchema).annotate({
    description: "The tools this run switched on; empty when none was added.",
  }),
  user: SyncApplicationSchema,
});
