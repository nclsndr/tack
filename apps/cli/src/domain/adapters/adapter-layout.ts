import type { Path } from "effect";
import { linkableKinds, resourceKinds, type LinkableKind } from "../resources/kinds.ts";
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

/** The descriptor fields that hold each linkable kind's folder, at a project and for the user. */
const kindDirectoryFields = {
  skill: { project: "projectSkillDirectory", user: "userSkillDirectory" },
  agent: { project: "projectAgentDirectory", user: "userAgentDirectory" },
} as const satisfies Record<AdapterLayoutKind, Record<"project" | "user", keyof AdapterDescriptor>>;

const resourceDirectorySegments = (
  descriptor: AdapterDescriptor,
  target: TargetKind,
  kind: AdapterLayoutKind,
): ReadonlyArray<string> | undefined =>
  descriptor[kindDirectoryFields[kind][target._tag === "project-root" ? "project" : "user"]];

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
  kind: AdapterLayoutKind,
) => resourceDirectorySegments(descriptor, target, kind) !== undefined;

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
 * The other adapters whose skills folder each harness also reads, as the harness's own docs say.
 * Cursor reads Claude Code's folder only with its third-party setting on, which Tack cannot see.
 */
const alsoReadsSkillsOf: Partial<Record<AdapterId, ReadonlyArray<AdapterId>>> = {
  cline: ["claude"],
  copilot: ["claude", "codex"],
  cursor: ["claude", "codex"],
  gemini: ["codex"],
  opencode: ["claude", "codex"],
  pi: ["codex"],
};

/**
 * The adapters whose harness reads the folder where one adapter links a kind: that adapter first,
 * then every other in canonical order. Only skills folders are read by other harnesses.
 */
export const folderReaders = (
  owner: AdapterId,
  kind: AdapterLayoutKind,
): ReadonlyArray<AdapterId> => [
  owner,
  ...(kind === "skill"
    ? adapterIds.filter(
        (reader) => reader !== owner && (alsoReadsSkillsOf[reader] ?? []).includes(owner),
      )
    : []),
];

/**
 * What disabling one adapter does to a link: a link lives while an enabled adapter's harness reads
 * its folder.
 *
 * @param enabled - The enabled adapters before the disable.
 * @returns Absence when the disable leaves the link alone: the disabled adapter's harness does not
 *   read its folder, or the adapter that placed it stays enabled. Otherwise the other enabled
 *   adapters whose harness reads its folder, which keep it; none when it goes.
 */
export const adaptersKeepingLink = (
  link: {
    readonly adapter: AdapterId;
    readonly address: { readonly kind: AdapterLayoutKind };
  },
  disabled: AdapterId,
  enabled: ReadonlyArray<AdapterId>,
): ReadonlyArray<AdapterId> | undefined => {
  const readers = folderReaders(link.adapter, link.address.kind);
  const remaining = enabled.filter((adapter) => adapter !== disabled);
  return readers.includes(disabled) === false || remaining.includes(link.adapter) === true
    ? undefined
    : readers.filter((reader) => remaining.includes(reader));
};

/** Whether a link of a disabled adapter lives on, because an enabled adapter's harness reads its folder. */
export const isKeptLink = (
  link: Parameters<typeof adaptersKeepingLink>[0],
  enabled: ReadonlyArray<AdapterId>,
): boolean =>
  enabled.includes(link.adapter) === false &&
  (adaptersKeepingLink(link, link.adapter, enabled) ?? []).length > 0;

/** Every folder where an adapter may hold managed links for these targets, in every linkable kind. */
export const harnessLinkFolders = (
  targets: ReadonlyArray<AdapterLayoutTarget>,
): ReadonlyArray<string> =>
  targets.flatMap((target) =>
    adapterIds.flatMap((adapter) =>
      linkableKinds.flatMap((kind) => resourceDirectory(adapter, target, kind) ?? []),
    ),
  );
