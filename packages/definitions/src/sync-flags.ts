import { Schema } from "effect";
import type { ExtensionId } from "./extensions.ts";

/**
 * The flags extensions add to `tack sync`, by the name the request and the plan's options give
 * each. A flag leaves its owner's mounts out of the plan, and is in the grammar, the help and the
 * completion of `sync` only while its owner is on.
 */
export const syncFlags = {
  noDocs: { owner: "docs", name: "no-docs", description: "Omit project docs mounts" },
} as const satisfies Record<
  string,
  { readonly owner: ExtensionId; readonly name: string; readonly description: string }
>;

type SyncFlagKey = keyof typeof syncFlags;

/** The flags of extensions one sync request gives. */
export type SyncFlags = { readonly [Key in SyncFlagKey]?: boolean };

/** The fields the flags add to the options a sync plan echoes, each present only when given. */
export const syncFlagFields = {
  noDocs: Schema.optionalKey(Schema.Literal(true)),
} satisfies Record<SyncFlagKey, unknown>;

/** Every contributed flag by its key, with the extension that owns it. */
export const syncFlagEntries: ReadonlyArray<
  readonly [SyncFlagKey, (typeof syncFlags)[SyncFlagKey]]
> = [["noDocs", syncFlags.noDocs]];

/** The extensions whose mounts a request leaves out. */
export const ownersLeftOut = (flags: SyncFlags): ReadonlyArray<ExtensionId> =>
  syncFlagEntries.flatMap(([key, { owner }]) => (flags[key] === true ? [owner] : []));

/** A request that leaves out the mounts of every extension. */
export const everyOwnerLeftOut = { noDocs: true } as const satisfies Required<SyncFlags>;
