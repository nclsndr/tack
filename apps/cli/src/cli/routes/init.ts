import { Effect, Schema } from "effect";
import { agentAdapterIds } from "../../domain/agents/agent-adapter.ts";
import { InitApplicationSchema, InitPlanSchema } from "../../domain/setup/machine-init-schema.ts";
import {
  agentHomes,
  runMachineInit,
  type MachineInitExecution,
} from "../../features/setup/machine-init.ts";
import {
  extensionNeededPayload,
  type ExtensionNeed,
} from "../../domain/extensions/extension-need.ts";
import { readExtensionNeeds } from "../../features/extensions/extensions.ts";
import { argvLine } from "../../domain/hints/next-commands.ts";
import { invocation as commandArgv } from "../envelope/command-line.ts";
import { syncOutcome, toJson, withExtensionNeeds } from "../envelope/outcomes.ts";
import type { PublicOutcome } from "../envelope/public-outcome.ts";
import { afterSync } from "./sync.ts";
import { init } from "../commands/init.ts";
import { renderInit } from "../human/init.ts";
import { cwdOrCurrent, implement } from "./route.ts";

const validInitPlan = Schema.decodeUnknownSync(InitPlanSchema, { onExcessProperty: "error" });
const validInitApplication = Schema.decodeUnknownSync(InitApplicationSchema, {
  onExcessProperty: "error",
});

/** The diagnostic code of a setup that found no agent and was given none. */
const agentHomeNotFound = "agent-home-not-found";

/** Every adapter `--adapter` accepts, in table order, such as `claude, codex or cursor`. */
const adapterChoices = `${agentAdapterIds.slice(0, -1).join(", ")} or ${agentAdapterIds.at(-1)}`;

/**
 * The note on the agents found on a set-up machine and left off, naming the command that enables
 * them after it previews their links on every target. It is information: nothing is wrong.
 */
const agentFoundNotEnabled = (plan: MachineInitExecution["plan"]) => {
  const adapters = plan.adapters.notEnabled;
  if (adapters.length === 0) return [];
  const next = commandArgv("adapter-enable", ...adapters);
  const one = adapters.length === 1;
  return [
    {
      code: "agent-found-not-enabled",
      details: { adapters: [...adapters], next },
      message: `Found ${new Intl.ListFormat("en").format(adapters)} in this home and left ${one ? "it" : "them"} off: init enables the agents it finds only when none is enabled yet. Run \`${argvLine(next)}\` to preview linking ${one ? "it" : "them"} on every target, then add --apply.`,
      severity: "info" as const,
    },
  ];
};

/**
 * Presents what `tack init` planned and applied. Its user part is exactly `sync --user`'s payload,
 * with that sync's diagnostics. It is partial when that sync is, or when no agent was found or
 * named, in which case only the state is set up and the sync's own no-adapter warning is replaced
 * by one that names the agent folders looked for. Agents found and left off on a set-up machine are
 * an info note that keeps it a success.
 */
const machineInitOutcome = (
  { plan, applied }: MachineInitExecution,
  needs: ReadonlyArray<ExtensionNeed>,
): PublicOutcome => {
  const sync = syncOutcome({ plan: plan.sync, applied: applied.sync }, undefined);
  const noAgent = plan.adapters.enabled.length === 0 && plan.adapters.toEnable.length === 0;
  const diagnostics = [
    ...(noAgent
      ? [
          {
            code: agentHomeNotFound,
            message: `No agent folder was found in ${plan.home} (it looks for ${Object.values(agentHomes).flat().join(", ")}), so Tack has no agent to link into. Name yours with --adapter ${adapterChoices}.`,
            severity: "warning" as const,
          },
        ]
      : []),
    ...sync.diagnostics.filter(
      (diagnostic) => noAgent === false || diagnostic.code !== "no-adapters-enabled",
    ),
  ];
  const extensionsNeeded = needs.map(extensionNeededPayload);
  return withExtensionNeeds(
    {
      classification: diagnostics.length === 0 ? "success" : "partial",
      diagnostics: [...diagnostics, ...agentFoundNotEnabled(plan)],
      plan: toJson(
        validInitPlan({
          kind: "init-plan",
          stateDirectory: plan.stateDirectory,
          state: plan.state,
          adapters: plan.adapters,
          user: sync.plan,
          handMade: plan.handMade,
          extensionsNeeded,
        }),
      ),
      applied: toJson(
        validInitApplication({
          kind: "init-application",
          state: applied.state,
          adaptersEnabled: applied.adaptersEnabled,
          user: sync.applied,
          extensionsNeeded,
        }),
      ),
    },
    needs,
    "info",
  );
};

/** `tack init`: one machine setup, written at once: state, agents and their user links. */
export const initCommand = implement(init, {
  view: renderInit,
  run: (invocation, { stateOptions }) =>
    Effect.gen(function* () {
      const cwd = yield* cwdOrCurrent(undefined);
      // Read before init writes: no state yet means no source, so nothing is needed.
      const needs = yield* readExtensionNeeds(stateOptions).pipe(
        Effect.orElseSucceed((): ReadonlyArray<ExtensionNeed> => []),
      );
      const execution = yield* runMachineInit(stateOptions, {
        cwd,
        ...(invocation.adapters === undefined ? {} : { adapters: invocation.adapters }),
      });
      yield* afterSync(stateOptions, true);
      return machineInitOutcome(execution, needs);
    }),
});
