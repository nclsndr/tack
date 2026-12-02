import { defineCommand, InvocationIssue, previewApply } from "@tackup/definitions";
import { Effect } from "effect";
import { Flag } from "effect/cli";
import {
  AgentCapabilitySchema,
  type AgentAdapterId,
} from "../../domain/agents/agent-adapter-schema.ts";
import { decodeAdapters, repeatableAdapterFlag } from "./adapter.ts";
import type { ReconcilePlanningRequest } from "./model.ts";
import { booleanFlag, optionalFlag, optionalStringFlag } from "./flag-utils.ts";
import { extensionOff } from "./enabled-extensions.ts";
import { SyncApplicationSchema, SyncPlanSchema } from "../../domain/reconciliation/sync-schema.ts";
import { allFlag, cwdFlag, projectFlag, selectorFrom, userFlag } from "./target-selector.ts";

/** Flags for one combined resource and docs sync. */
const planningFlags = {
  adapters: repeatableAdapterFlag("Limit planning to this enabled adapter; repeatable"),
  requiredCapability: optionalFlag(
    Flag.Literals("require-capability", AgentCapabilitySchema.literals),
    "Block the plan when a selected adapter lacks this capability",
  ),
  cwd: cwdFlag,
  all: allFlag,
  includeOptional: booleanFlag("include-optional", "Include optional skill dependencies"),
  noAdapters: booleanFlag("no-adapters", "Plan without any adapter; cannot combine with --adapter"),
  noDocs: booleanFlag("no-docs", "Omit project docs mounts"),
  source: optionalStringFlag(
    "source",
    "Plan only the links and docs mounts of this source label or registration ID",
  ),
  projectName: projectFlag,
  user: userFlag,
} as const;

/** Refuses a combination of planning flags. */
const invalidFlag = (message: string) =>
  Effect.fail(new InvocationIssue({ code: "invalid-flag", message }));

/** `tack sync`: preview, then apply, the selected links and docs mounts. */
export const sync = defineCommand({
  tag: "sync",
  owner: "core",
  grammar: { ...planningFlags, ...previewApply },
  decode: (
    {
      apply,
      adapters,
      requiredCapability,
      cwd,
      all,
      includeOptional,
      noAdapters,
      noDocs,
      source,
      projectName,
      user,
    },
    { enabledExtensions },
  ) =>
    Effect.gen(function* () {
      if (noAdapters === true && adapters.length > 0)
        return yield* invalidFlag("--no-adapters cannot be combined with --adapter.");
      if (noDocs === true && enabledExtensions.has("docs") === false)
        return yield* new InvocationIssue(extensionOff("docs", "--no-docs"));
      if (noAdapters && noDocs)
        return yield* invalidFlag("--no-adapters cannot be combined with --no-docs.");
      const adapterOverride =
        noAdapters === true
          ? ([] satisfies ReadonlyArray<AgentAdapterId>)
          : adapters.length === 0
            ? undefined
            : yield* decodeAdapters(adapters);
      const selector = yield* selectorFrom({ projectName, user, all, cwd });
      if (noAdapters && selector._tag === "user")
        return yield* invalidFlag("--no-adapters has no docs mounts for --user.");
      return {
        apply,
        ...(adapterOverride === undefined ? {} : { adapterOverride }),
        ...(cwd === undefined ? {} : { cwd }),
        includeOptional,
        noDocs,
        ...(requiredCapability === undefined ? {} : { requiredCapability }),
        selector,
        ...(source === undefined ? {} : { source }),
      } satisfies ReconcilePlanningRequest & { readonly apply: boolean };
    }),
  writes: "files",
  stable: true,
  payloads: { plan: SyncPlanSchema, applied: SyncApplicationSchema },
  help: {
    row: { group: "select-and-deliver", usage: "sync", summary: "create and remove links" },
    description:
      "Preview selected resource links and attached project docs mounts; --apply replans and writes them. Bare selects the containing project; --all selects every project and the user target.",
    examples: [
      { command: "tack sync --project demo" },
      { command: "tack sync --project demo --no-adapters --apply" },
      { command: "tack sync --user --apply" },
      {
        command: "tack sync --all --source brain",
        description: "Preview only the links and docs mounts of one source",
      },
    ],
  },
});
