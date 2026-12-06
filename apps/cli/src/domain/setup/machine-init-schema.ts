import { Schema } from "effect";
import { HandMadeEntrySchema } from "../agents/hand-made-entry.ts";
import { AgentAdapterIdSchema } from "../agents/agent-adapter-schema.ts";
import { ExtensionNeededSchema } from "../extensions/extension-need.ts";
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
    notEnabled: Schema.Array(AgentAdapterIdSchema).annotate({
      description: "The agents found and left off, since an adapter was already enabled.",
    }),
    detection: Schema.Array(AgentDetectionSchema).annotate({
      description: "Every adapter's home folder and whether it exists; empty under --adapter.",
    }),
    source: Schema.Literals(["detected", "requested"]).annotate({
      description:
        "detected: init enables the agents found only when none was enabled; requested: --adapter named them and nothing was looked for.",
    }),
  }),
  user: SyncPlanSchema.annotate({
    description:
      "The plan tack sync --user makes once those adapters are enabled: on a new machine, the built-in skills.",
  }),
  handMade: Schema.Array(HandMadeEntrySchema).annotate({
    description:
      "Entries in the agents' user skill, command and agent definition folders that Tack has no record of. Init leaves them untouched.",
  }),
  extensionsNeeded: Schema.Array(ExtensionNeededSchema).annotate({
    description:
      "Each extension that is off while registered sources declare its kinds. Init never turns one on.",
  }),
});

/** What `tack init` wrote, beside the plan it applied. */
export const InitApplicationSchema = Schema.Struct({
  kind: Schema.Literal("init-application"),
  state: Schema.Literals(["created", "existed"]),
  adaptersEnabled: Schema.Array(AgentAdapterIdSchema).annotate({
    description: "The adapters this run enabled; empty when none was added.",
  }),
  user: SyncApplicationSchema,
  extensionsNeeded: Schema.Array(ExtensionNeededSchema).annotate({
    description: "The same extensions as the plan's: init left them off.",
  }),
});
