import { type AnyCommandSpec, modeOf, type MutationMode } from "@tackup/definitions";
import { Schema } from "effect";
import { SyncApplicationSchema, SyncPlanSchema } from "../../domain/reconciliation/sync-schema.ts";
import { InitApplicationSchema, InitPlanSchema } from "../../domain/setup/machine-init-schema.ts";
import { VersionReportSchema } from "../../version.ts";
import { ExploreSessionSchema, HelpPayloadSchema } from "./command-payloads.ts";
import { type CoreSpec, coreSpecs } from "./core-specs.ts";
import type { DeclaredTag, FlagRequestTag, Invocation } from "./model.ts";

/** The envelope slots a successful or partial run can fill. */
export const payloadSlots = ["result", "plan", "applied"] as const;

/** One envelope payload slot. */
export type PayloadSlot = (typeof payloadSlots)[number];

/**
 * The kinds of the stable `--json` payloads, the only payloads published with a schema. Each is the
 * `kind` literal of the schema that describes it.
 */
export const stablePayloadKinds = [
  "doctor-report",
  "skill-status",
  "sync-plan",
  "sync-application",
  "init-plan",
  "init-application",
  "upgrade-guide",
] as const;

/** A payload schema: it decodes and encodes without any service. */
type PayloadSchema = Schema.Codec<unknown>;

/** A payload schema led by the `kind` of a stable payload. */
type StablePayloadSchema = PayloadSchema & {
  readonly fields: { readonly kind: Schema.Literal<(typeof stablePayloadKinds)[number]> };
};

/** The schema of each slot a command fills; a slot it never fills is absent. */
export type PayloadSchemas<S extends PayloadSchema = PayloadSchema> = {
  readonly [Slot in PayloadSlot]?: S;
};

/**
 * The public contract of one command: how it changes state and the schema of each payload slot. A
 * stable command's payloads are part of the stable `--json` contract, so each of its schemas names
 * a stable kind. The path is declared only where the tag's words do not spell it (see
 * `commandPathOf`). A built command's mode comes from its write reach; a declared command names it.
 */
export type CommandDeclaration = {
  readonly path?: readonly [string, ...Array<string>];
  readonly mode: MutationMode;
} & (
  | ({ readonly stable?: false } & PayloadSchemas)
  | ({ readonly stable: true } & PayloadSchemas<StablePayloadSchema>)
);

/**
 * The declaration a spec gives its command: the mode its write reach decides, its payload schemas,
 * and its path and stability where it declares them.
 */
export const declarationOf = (spec: AnyCommandSpec) => ({
  mode: modeOf(spec.writes),
  ...(spec.path === undefined ? {} : { path: spec.path }),
  ...(spec.stable === true ? { stable: true as const } : {}),
  ...spec.payloads,
});

/** The declaration of one built spec, with its payload schemas' own types. */
type BuiltDeclaration<S extends CoreSpec> = { readonly mode: MutationMode } & S["payloads"] &
  (S extends { readonly stable: true } ? { readonly stable: true } : unknown) &
  (S extends { readonly path: infer Path } ? { readonly path: Path } : unknown);

/** The declarations of the commands built with the command builder, derived from their specs. */
const builtDeclarations =
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Each entry is `declarationOf` its spec, keyed by the spec's tag.
  Object.fromEntries(coreSpecs.map((spec) => [spec.tag, declarationOf(spec)])) as {
    readonly [S in CoreSpec as S["tag"]]: BuiltDeclaration<S>;
  };

/**
 * The declarations of the commands not built with the command builder yet, by tag. A tag spells
 * its command path, so envelope command names and command paths derive from the tag, or from the
 * path declared where the words differ. Parser tests keep this table in agreement with the tree.
 */
const declaredDeclarations = {
  explore: { mode: "conditional", result: ExploreSessionSchema },
  // It writes at once and reports what it planned beside what it applied.
  init: { mode: "immediate", stable: true, plan: InitPlanSchema, applied: InitApplicationSchema },
  sync: {
    mode: "preview-apply",
    stable: true,
    plan: SyncPlanSchema,
    applied: SyncApplicationSchema,
  },
  // `--apply` publishes the plan it wrote as `applied`, so both slots hold the same plan.
} as const satisfies Record<Exclude<DeclaredTag, FlagRequestTag>, CommandDeclaration>;

/** Every command's declaration, by tag: the built ones and the declared ones, each tag once. */
export const commandDeclarations = {
  ...declaredDeclarations,
  ...builtDeclarations,
} satisfies Record<Exclude<Invocation["_tag"], FlagRequestTag>, CommandDeclaration>;

/** The payload schemas of the `--help` and `--version` requests, which no command word selects. */
const flagRequestPayloads = {
  help: { result: HelpPayloadSchema },
  version: { result: VersionReportSchema },
} as const satisfies Record<FlagRequestTag, PayloadSchemas>;

type InvocationPayloads = typeof commandDeclarations & typeof flagRequestPayloads;

/** The payload schemas of one invocation, a command or a flag request. */
export const payloadSchemasOf = (tag: Invocation["_tag"]): PayloadSchemas =>
  tag === "help" || tag === "version" ? flagRequestPayloads[tag] : commandDeclarations[tag];

/** The decoded type of what an invocation declares for one slot; `never` for a slot it never fills. */
export type DeclaredPayload<
  Tag extends Invocation["_tag"],
  Slot extends PayloadSlot,
> = Tag extends unknown
  ? InvocationPayloads[Tag] extends { readonly [K in Slot]: { readonly Type: infer A } }
    ? A
    : never
  : never;
