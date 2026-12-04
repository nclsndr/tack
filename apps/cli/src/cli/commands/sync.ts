import {
  type AnyCommandSpec,
  defineCommand,
  type ExtensionId,
  InvocationIssue,
  type Parsed,
  previewApply,
  syncFlagEntries,
  type SyncFlags,
} from "@tackup/definitions";
import { Effect } from "effect";
import { Flag } from "effect/cli";
import {
  AgentCapabilitySchema,
  type AgentAdapterId,
} from "../../domain/agents/agent-adapter-schema.ts";
import { decodeAdapters, repeatableAdapterFlag } from "./adapter.ts";
import type { ReconcilePlanningRequest } from "./model.ts";
import { booleanFlag, optionalFlag, optionalStringFlag } from "./flag-utils.ts";
import { SyncApplicationSchema, SyncPlanSchema } from "../../domain/reconciliation/sync-schema.ts";
import { allFlag, cwdFlag, projectFlag, selectorFrom, userFlag } from "./target-selector.ts";

/** Flags for one sync of every kind of link. */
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
  source: optionalStringFlag(
    "source",
    "Plan only the links of this source: its label, registration ID or folder",
  ),
  projectName: projectFlag,
  user: userFlag,
} as const;

/** Refuses a combination of planning flags. */
const invalidFlag = (message: string) =>
  Effect.fail(new InvocationIssue({ code: "invalid-flag", message }));

/** The flags the extensions of a set add, each under its key in the request. */
const contributedFlags = (enabled: ReadonlySet<ExtensionId>) =>
  Object.fromEntries(
    syncFlagEntries.flatMap(([key, { owner, name, description }]) =>
      enabled.has(owner) ? [[key, booleanFlag(name, description)] as const] : [],
    ),
  );

const grammar = { ...planningFlags, ...previewApply } as const;

/** Decodes one sync request from its parsed flags. */
const decodeSync = ({
  apply,
  adapters,
  requiredCapability,
  cwd,
  all,
  includeOptional,
  noAdapters,
  source,
  projectName,
  user,
  ...contributed
}: Parsed<typeof grammar> & SyncFlags) =>
  Effect.gen(function* () {
    if (noAdapters === true && adapters.length > 0)
      return yield* invalidFlag("--no-adapters cannot be combined with --adapter.");
    const given = syncFlagEntries.find(([key]) => contributed[key] === true);
    if (noAdapters && given !== undefined)
      return yield* invalidFlag(`--no-adapters cannot be combined with --${given[1].name}.`);
    const adapterOverride =
      noAdapters === true
        ? ([] satisfies ReadonlyArray<AgentAdapterId>)
        : adapters.length === 0
          ? undefined
          : yield* decodeAdapters(adapters);
    const selector = yield* selectorFrom({ projectName, user, all, cwd });
    if (noAdapters && selector._tag === "user")
      return yield* invalidFlag("--no-adapters leaves nothing to plan for --user.");
    return {
      apply,
      ...(adapterOverride === undefined ? {} : { adapterOverride }),
      ...(cwd === undefined ? {} : { cwd }),
      includeOptional,
      ...contributed,
      ...(requiredCapability === undefined ? {} : { requiredCapability }),
      selector,
      ...(source === undefined ? {} : { source }),
    } satisfies ReconcilePlanningRequest & { readonly apply: boolean };
  });

/** `tack sync`: preview, then apply, the selected links and docs mounts. */
export const sync = defineCommand({
  tag: "sync",
  owner: "core",
  grammar,
  decode: (parsed) => decodeSync(parsed),
  writes: "files",
  userTarget: "selected",
  stable: true,
  payloads: { plan: SyncPlanSchema, applied: SyncApplicationSchema },
  help: {
    row: { group: "select-and-deliver", usage: "sync", summary: "create and remove links" },
    description:
      "Preview the links of the selected and attached resources; --apply replans and writes them. Bare selects the containing project; --all selects every project and the user target.",
    examples: [
      { command: "tack sync --project demo" },
      { command: "tack sync --project demo --no-adapters --apply" },
      { command: "tack sync --user --apply" },
      {
        command: "tack sync --all --source brain",
        description: "Preview only the links of one source",
      },
    ],
  },
});

/** The extension that owns a flag of `sync`, when one contributes it. */
export const syncFlagOwner = (flag: string): ExtensionId | undefined =>
  syncFlagEntries.find(([, { name }]) => `--${name}` === flag)?.[1].owner;

/** `sync` for the extensions enabled on this machine, with the flags they contribute. */
export const syncFor = (enabled: ReadonlySet<ExtensionId>): AnyCommandSpec => ({
  ...sync,
  grammar: { ...grammar, ...contributedFlags(enabled) },
});
