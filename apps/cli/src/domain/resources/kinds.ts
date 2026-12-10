import type { ExtensionId } from "@tackup/definitions";
import { Schema } from "effect";

/** The resource kinds observable in the unified catalog. */
export const ResourceKindSchema = Schema.Literals(["skill", "agent", "hook", "script", "docs"]);
/** A resource kind observable in the unified catalog. */
export type ResourceKind = typeof ResourceKindSchema.Type;

/** What Tack does with resources of one kind. */
type ResourceKindTraits = {
  /** A namespace can include or exclude it, so it takes part in selection. */
  readonly selectable: boolean;
  /** An adapter delivers it as a managed symbolic link. */
  readonly linkable: boolean;
  /** A skill or agent can name it as a dependency. */
  readonly dependencyTarget: boolean;
  /** `tack import` can copy it from an upstream repository. */
  readonly importable: boolean;
  /** Its Tack metadata sets an activation, dependencies and projects. */
  readonly activation: boolean;
  /** The `tack.yaml` key that declares resources of this kind. */
  readonly declarationKey: string;
  /** What one resource of this kind is on disk, and so what a link to it points at. */
  readonly entryType: "file" | "directory";
  /** Who delivers it: the core, or the extension that owns the kind. */
  readonly owner: "core" | ExtensionId;
  /** Its owner delivers it as a mount: one link into a project's folder of that kind. */
  readonly mounts: boolean;
  /**
   * An adapter delivers it as entries Tack writes into a harness's settings file and records
   * owning, not as a link.
   */
  readonly settingsEntries: boolean;
  /** Its activation when its Tack metadata sets none, in a project and for the user. */
  readonly defaultActivation: "default" | "opt-in";
};

/**
 * One row per resource kind. Every set of kinds and every per-kind fact is read from here, so
 * adding a kind is one row the compiler asks for, not a search for hand-spelled lists.
 */
export const resourceKinds = {
  skill: {
    selectable: true,
    linkable: true,
    dependencyTarget: true,
    importable: true,
    activation: true,
    declarationKey: "skills",
    entryType: "directory",
    owner: "core",
    mounts: false,
    settingsEntries: false,
    defaultActivation: "default",
  },
  agent: {
    selectable: true,
    linkable: true,
    dependencyTarget: true,
    importable: false,
    activation: true,
    declarationKey: "agents",
    entryType: "file",
    owner: "core",
    mounts: false,
    settingsEntries: false,
    defaultActivation: "default",
  },
  // A hook runs a program on every matching harness event without being invoked, so it starts
  // nothing until the operator picks it.
  hook: {
    selectable: true,
    linkable: false,
    dependencyTarget: false,
    importable: false,
    activation: true,
    declarationKey: "hooks",
    entryType: "file",
    owner: "core",
    mounts: false,
    settingsEntries: true,
    defaultActivation: "opt-in",
  },
  script: {
    selectable: false,
    linkable: false,
    dependencyTarget: false,
    importable: false,
    activation: false,
    declarationKey: "scripts",
    entryType: "file",
    owner: "scripts",
    mounts: false,
    settingsEntries: false,
    defaultActivation: "default",
  },
  docs: {
    selectable: false,
    linkable: false,
    dependencyTarget: false,
    importable: false,
    activation: false,
    declarationKey: "docs",
    entryType: "directory",
    owner: "docs",
    mounts: true,
    settingsEntries: false,
    defaultActivation: "default",
  },
} as const satisfies Record<ResourceKind, ResourceKindTraits>;

type ResourceKindFlag =
  | "selectable"
  | "linkable"
  | "dependencyTarget"
  | "importable"
  | "activation"
  | "mounts"
  | "settingsEntries";

/** The kinds whose row sets one flag. */
type KindsWhere<Flag extends ResourceKindFlag> = {
  [Kind in ResourceKind]: (typeof resourceKinds)[Kind][Flag] extends true ? Kind : never;
}[ResourceKind];

/** A kind that takes part in namespace selection: skill, agent or hook. */
export type SelectableKind = KindsWhere<"selectable">;
/** A kind that adapters deliver as a managed link: skill or agent. */
export type LinkableKind = KindsWhere<"linkable">;
/** A kind whose Tack metadata sets an activation: skill, agent or hook. */
export type ActivationKind = KindsWhere<"activation">;
/** A kind that adapters deliver as owned entries in a harness's settings file: hook. */
type SettingsEntryKind = KindsWhere<"settingsEntries">;
/** A kind an adapter delivers into a harness, as a managed link or as owned entries. */
export type HarnessKind = LinkableKind | SettingsEntryKind;

/** Lists the kinds whose row sets one flag, in catalog order. */
const kindsWhere = <Flag extends ResourceKindFlag>(flag: Flag): ReadonlyArray<KindsWhere<Flag>> =>
  ResourceKindSchema.literals.filter(
    (kind): kind is KindsWhere<Flag> => resourceKinds[kind][flag] === true,
  );

/** A kind its owner delivers as a mount: docs. */
export type MountedKind = KindsWhere<"mounts">;

/** Whether a resource is of a kind delivered as a mount, narrowing any union keyed by `kind`. */
export const isMounted = <Value extends { readonly kind: ResourceKind }>(
  value: Value,
): value is Extract<Value, { readonly kind: MountedKind }> => resourceKinds[value.kind].mounts;

/** The kinds that take part in namespace selection, in catalog order. */
export const selectableKinds = kindsWhere("selectable");
/** The kinds that adapters deliver as managed links, in catalog order. */
export const linkableKinds = kindsWhere("linkable");
/** The kinds their owner delivers as mounts, in catalog order. */
export const mountedKinds = kindsWhere("mounts");
/** The kinds a dependency edge can point at, in catalog order. */
export const dependencyTargetKinds = kindsWhere("dependencyTarget");

/** Whether resources of this kind take part in namespace selection. */
export const isSelectableKind = (kind: ResourceKind): kind is SelectableKind =>
  resourceKinds[kind].selectable;

/** Whether adapters deliver resources of this kind as managed links. */
export const isLinkableKind = (kind: ResourceKind): kind is LinkableKind =>
  resourceKinds[kind].linkable;

/** Whether an adapter delivers resources of this kind, as managed links or as owned entries. */
export const isHarnessKind = (kind: ResourceKind): kind is HarnessKind =>
  resourceKinds[kind].linkable || resourceKinds[kind].settingsEntries;

/** The kinds adapters deliver into a harness, as links or as entries, in catalog order. */
export const harnessKinds = ResourceKindSchema.literals.filter(isHarnessKind);

/** What an adapter does to deliver a kind, as a sentence says it: `link` a file, `write` an entry. */
export const deliveryVerb = (kind: HarnessKind) =>
  resourceKinds[kind].linkable ? "link" : "write";

/** Whether a resource of this kind sets an activation, narrowing any union keyed by `kind`. */
export const hasActivation = <Value extends { readonly kind: ResourceKind }>(
  value: Value,
): value is Extract<Value, { readonly kind: ActivationKind }> =>
  resourceKinds[value.kind].activation;
