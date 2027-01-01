import type { Path } from "effect";
import {
  linkableKinds,
  resourceKinds,
  type HarnessKind,
  type LinkableKind,
} from "../resources/kinds.ts";
import type { AdapterDescriptor, AdapterId } from "./adapter-schema.ts";
import { adapterDescriptor, adapterIds } from "./adapter.ts";

/** A concrete user or project-root target whose adapter directories can receive managed links. */
export type AdapterLayoutTarget = {
  readonly _tag: "project-root" | "user";
  readonly canonicalPath: string;
};

/** A resource kind that an adapter can receive as a managed link. */
export type AdapterLayoutKind = LinkableKind;

/** The facts that place one managed link: its adapter, kind and name, and target. */
export type AdapterLayoutLink = {
  readonly adapter: AdapterId;
  readonly address: { readonly kind: AdapterLayoutKind; readonly name: string };
  readonly target: AdapterLayoutTarget;
};

type TargetKind = Pick<AdapterLayoutTarget, "_tag">;

/**
 * The descriptor fields that hold where each harness kind is delivered, at a project and for the
 * user: the folder of a linkable kind, the settings file of a kind delivered as entries.
 */
const kindDestinationFields = {
  skill: { project: "projectSkillDirectory", user: "userSkillDirectory" },
  agent: { project: "projectAgentDirectory", user: "userAgentDirectory" },
  hook: { project: "projectHookSettings", user: "userHookSettings" },
} as const satisfies Record<HarnessKind, Record<"project" | "user", keyof AdapterDescriptor>>;

const resourceDirectorySegments = (
  descriptor: AdapterDescriptor,
  target: TargetKind,
  kind: HarnessKind,
): ReadonlyArray<string> | undefined =>
  descriptor[kindDestinationFields[kind][target._tag === "project-root" ? "project" : "user"]];

const windowsPathPattern = /^(?:[A-Za-z]:[\\/]|\\\\)/;

/**
 * Appends adapter-owned segments to a canonical path using that path's own separator, so a
 * Windows-shaped target derives the same destination on every host platform.
 */
const joinCanonicalPath = (canonicalPath: string, segments: ReadonlyArray<string>) => {
  const windowsPath = windowsPathPattern.test(canonicalPath);
  const separator = windowsPath ? "\\" : "/";
  const normalized = windowsPath ? canonicalPath.replaceAll("/", "\\") : canonicalPath;
  const prefix = normalized.endsWith(separator) ? normalized : `${normalized}${separator}`;
  return `${prefix}${segments.join(separator)}`;
};

/**
 * Reports whether an adapter delivers one resource kind to a target kind.
 *
 * Delivery derives only from the adapter's directories, so the planner, status, and persisted
 * evidence cannot disagree about which kinds an adapter receives.
 */
export const deliversKind = (
  descriptor: AdapterDescriptor,
  target: TargetKind,
  kind: HarnessKind,
) => resourceDirectorySegments(descriptor, target, kind) !== undefined;

/**
 * Where an adapter writes a target's hooks, under the target: a project root's shared hook file
 * while its project's hooks are on, else the adapter's own settings file for the target kind.
 */
const hookSegments = (
  adapter: AdapterId,
  target: TargetKind,
  projectHookAdapters: ReadonlyArray<AdapterId>,
): ReadonlyArray<string> | undefined => {
  const descriptor = adapterDescriptor(adapter);
  const shared =
    target._tag === "project-root" && projectHookAdapters.includes(adapter)
      ? descriptor.sharedProjectHookSettings
      : undefined;
  return shared ?? resourceDirectorySegments(descriptor, target, "hook");
};

/**
 * A project root's shared hook file for an adapter, the settings file for hooks its team may
 * commit, such as Codex's `.codex/hooks.json`; absence for the user or an adapter without one.
 */
export const sharedHookSettingsPath = (
  adapter: AdapterId,
  target: AdapterLayoutTarget,
): string | undefined => {
  const segments = adapterDescriptor(adapter).sharedProjectHookSettings;
  return target._tag === "user" || segments === undefined
    ? undefined
    : joinCanonicalPath(target.canonicalPath, segments);
};

/**
 * The settings file where an adapter writes the entries of the hooks it delivers to a target, or
 * absence when it delivers no hook there.
 *
 * @param projectHookAdapters The adapters whose project hooks the target's project turned on: for
 * them, a project root's hooks go to its shared hook file.
 */
export const hookSettingsPath = (
  adapter: AdapterId,
  target: AdapterLayoutTarget,
  projectHookAdapters: ReadonlyArray<AdapterId> = [],
): string | undefined => {
  const segments = hookSegments(adapter, target, projectHookAdapters);
  return segments === undefined ? undefined : joinCanonicalPath(target.canonicalPath, segments);
};

/** One settings file an adapter writes a target's hooks into. */
export type HookFile = {
  readonly adapter: AdapterId;
  readonly target: AdapterLayoutTarget;
  readonly settingsPath: string;
};

/** Why Tack keeps a project's hooks out of a root's shared hook file. */
export const sharedHookFileIssues = ["user-file", "home-unknown"] as const;
export type SharedHookFileIssue = (typeof sharedHookFileIssues)[number];

/**
 * Why a project may not have its hooks in a root's shared hook file: the file is the user's own, as
 * for a root at the home folder, or nobody can tell, as the home folder is unknown. Absent when the
 * file is the project's to write.
 *
 * @param home The operator's home folder, canonical as project roots are.
 */
export const sharedHookFileIssue = (
  adapter: AdapterId,
  settingsPath: string,
  home: string | undefined,
): SharedHookFileIssue | undefined => {
  if (home === undefined) return "home-unknown";
  return settingsPath === hookSettingsPath(adapter, { _tag: "user", canonicalPath: home })
    ? "user-file"
    : undefined;
};

/**
 * Why Tack keeps every hook of a target out of one settings file: the {@link sharedHookFileIssue} of
 * a project root's shared hook file. Absent for any other file, which is the target's own.
 *
 * @param home The operator's home folder, canonical as project roots are.
 */
export const targetHookFileIssue = (
  { adapter, target, settingsPath }: HookFile,
  home: string | undefined,
): SharedHookFileIssue | undefined =>
  settingsPath === sharedHookSettingsPath(adapter, target)
    ? sharedHookFileIssue(adapter, settingsPath, home)
    : undefined;

/**
 * Whether an adapter delivers a kind to a target kind, a hook included in a project that turned its
 * project hooks on for the adapter.
 */
export const deliversKindTo = (
  adapter: AdapterId,
  target: TargetKind,
  kind: HarnessKind,
  projectHookAdapters: ReadonlyArray<AdapterId> = [],
) =>
  kind === "hook"
    ? hookSegments(adapter, target, projectHookAdapters) !== undefined
    : deliversKind(adapterDescriptor(adapter), target, kind);

/** Derives a kind-specific adapter directory, or absence when the adapter does not deliver it. */
export const resourceDirectory = (
  adapter: AdapterId,
  target: AdapterLayoutTarget,
  kind: AdapterLayoutKind,
): string | undefined => {
  const segments = resourceDirectorySegments(adapterDescriptor(adapter), target, kind);
  return segments === undefined ? undefined : joinCanonicalPath(target.canonicalPath, segments);
};

/** Returns the adapter filename for one resource: agents are Markdown files, skills directories. */
export const resourceName = (address: AdapterLayoutLink["address"]) =>
  resourceKinds[address.kind].entryType === "file" ? `${address.name}.md` : address.name;

/**
 * Derives the physical destination of one managed link from its adapter, address, and target.
 * Managed-link evidence always names a delivered kind, so any other input is a programming error.
 */
export const managedLinkDestinationPath = (link: AdapterLayoutLink) => {
  const directory = resourceDirectory(link.adapter, link.target, link.address.kind);
  if (directory === undefined)
    throw new Error("Managed-link evidence requires a supported adapter destination.");
  return joinCanonicalPath(directory, [resourceName(link.address)]);
};

/**
 * Derives the exact relative link text Tack writes so that a managed link resolves to its source.
 *
 * @param linkDirectory - The real directory containing the link, which is where the OS resolves
 *   its text. A lexical parent that crosses a symbolic link would produce a dangling link.
 * @returns Absence when no relative text can reach the source, such as across Windows volumes.
 */
export const managedLinkRelativeTarget = (
  linkDirectory: string,
  sourcePath: string,
  path: Path.Path,
): string | undefined => {
  const relativeTarget = path.relative(linkDirectory, sourcePath);
  return relativeTarget.length === 0 || path.isAbsolute(relativeTarget) === true
    ? undefined
    : relativeTarget;
};

/**
 * The other adapters whose skills folder each harness also reads, in a project and in the user's
 * home, as the harness's own docs say. Cursor reads Claude Code's folder only with its third-party
 * setting on, which Tack cannot see.
 */
const alsoReadsSkillsOf: Record<
  "project" | "user",
  Partial<Record<AdapterId, ReadonlyArray<AdapterId>>>
> = {
  project: {
    cline: ["claude"],
    copilot: ["claude", "codex"],
    cursor: ["claude", "codex"],
    gemini: ["codex"],
    opencode: ["claude", "codex"],
    pi: ["codex"],
  },
  // Cline reads only `~/.cline/skills` in the home, and Copilot CLI no `~/.claude/skills`.
  user: {
    copilot: ["codex"],
    cursor: ["claude", "codex"],
    gemini: ["codex"],
    opencode: ["claude", "codex"],
    pi: ["codex"],
  },
};

/** A link as the reader rule sees it: who placed it, its kind and the side of its target. */
type ReadLink = {
  readonly adapter: AdapterId;
  readonly address: { readonly kind: AdapterLayoutKind };
  readonly target: TargetKind;
};

/**
 * The adapters whose harness reads the folder where a link is: the adapter that placed it first,
 * then every other in canonical order. Only skills folders are read by other harnesses.
 */
export const folderReaders = (link: ReadLink): ReadonlyArray<AdapterId> => {
  const side = alsoReadsSkillsOf[link.target._tag === "project-root" ? "project" : "user"];
  return [
    link.adapter,
    ...(link.address.kind === "skill"
      ? adapterIds.filter(
          (reader) => reader !== link.adapter && (side[reader] ?? []).includes(link.adapter),
        )
      : []),
  ];
};

/** The enabled adapters, other than the one that placed a link, whose harness reads its folder. */
const keepersOf = (link: ReadLink, enabled: ReadonlyArray<AdapterId>) =>
  folderReaders(link).filter((reader) => reader !== link.adapter && enabled.includes(reader));

/** What disabling one adapter does to one link. A link lives while an enabled harness reads its folder. */
export type DisableEffect =
  /** The disabled adapter's harness does not read the folder, or the placing adapter stays on. */
  | { readonly _tag: "untouched" }
  /** No other enabled adapter's harness reads the folder. */
  | { readonly _tag: "removed" }
  /** The other enabled adapters whose harness reads the folder keep it. */
  | { readonly _tag: "kept"; readonly by: readonly [AdapterId, ...Array<AdapterId>] };

/**
 * Decides what disabling one adapter does to one link.
 *
 * @param enabled - The enabled adapters before the disable.
 */
export const disableEffect = (
  link: ReadLink,
  disabled: AdapterId,
  enabled: ReadonlyArray<AdapterId>,
): DisableEffect => {
  const remaining = enabled.filter((adapter) => adapter !== disabled);
  if (folderReaders(link).includes(disabled) === false || remaining.includes(link.adapter) === true)
    return { _tag: "untouched" };
  const [by, ...more] = keepersOf(link, remaining);
  return by === undefined ? { _tag: "removed" } : { _tag: "kept", by: [by, ...more] };
};

/** Whether a link of a disabled adapter lives on, because an enabled adapter's harness reads its folder. */
export const isKeptLink = (link: ReadLink, enabled: ReadonlyArray<AdapterId>): boolean =>
  enabled.includes(link.adapter) === false && keepersOf(link, enabled).length > 0;

/** A disabled adapter kept on one target: who keeps it and the kinds of its kept links there. */
export type KeptAdapter = {
  readonly adapter: AdapterId;
  readonly by: readonly [AdapterId, ...Array<AdapterId>];
  readonly kinds: ReadonlyArray<AdapterLayoutKind>;
};

/**
 * The disabled adapters whose links, all on one target, an enabled adapter's harness keeps, in
 * canonical order. Only a folder that holds a kept link is kept: an enabled adapter never opens
 * another's.
 */
export const keptAdapters = (
  links: ReadonlyArray<ReadLink>,
  enabled: ReadonlyArray<AdapterId>,
): ReadonlyArray<KeptAdapter> => {
  const kept = links.filter((link) => isKeptLink(link, enabled));
  return adapterIds.flatMap((adapter): Array<KeptAdapter> => {
    const own = kept.filter((link) => link.adapter === adapter);
    const [by, ...more] = adapterIds.filter((keeper) =>
      own.some((link) => keepersOf(link, enabled).includes(keeper)),
    );
    return by === undefined
      ? []
      : [{ adapter, by: [by, ...more], kinds: [...new Set(own.map((link) => link.address.kind))] }];
  });
};

/** Every folder where an adapter may hold managed links for these targets, in every linkable kind. */
export const harnessLinkFolders = (
  targets: ReadonlyArray<AdapterLayoutTarget>,
): ReadonlyArray<string> =>
  targets.flatMap((target) =>
    adapterIds.flatMap((adapter) =>
      linkableKinds.flatMap((kind) => resourceDirectory(adapter, target, kind) ?? []),
    ),
  );
