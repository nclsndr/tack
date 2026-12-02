import { docsSettingsOf, docsSliceOf } from "./docs-settings.ts";
import type { ExtensionId } from "./extensions.ts";
import type { ProjectSliceOf, SlotProject, SourceResource } from "./slots.ts";

/** A member of an extension's kind. */
type ProfileMember = SourceResource & { readonly kind: "docs" | "script" };

/** Why a part of a profile needs a project, as each profile operation says it. */
type ProjectOnly = {
  readonly apply: string;
  readonly adopt: string;
  readonly delivery: string;
};

/**
 * One extension's part of a profile: its own resources among the members, and how they merge into
 * its slice. It is pure and lives with the slice's schema, so the core splits a profile by owner
 * whether the extension is on or off; a part applied while it is off waits in the slice.
 */
export type ProfilePart<Id extends ExtensionId> = {
  /** Set when its members cannot go to the user target, with the words that say so. */
  readonly projectOnly?: ProjectOnly;
  /** What a project's own settings of it are called among an existing selection. */
  readonly settings?: string;
  /** Whether a project holds settings of its own, which an application would replace. */
  holdsSettings(this: void, slice: ProjectSliceOf<Id> | undefined): boolean;
  /** The members a project's slice holds, which `profile save` copies. */
  members(this: void, slice: ProjectSliceOf<Id> | undefined): ReadonlyArray<ProfileMember>;
  /** The slice with members added, which `profile adopt` stores; absent when it stores none. */
  readonly merged?: (
    project: SlotProject<Id>,
    added: ReadonlyArray<SourceResource>,
  ) => NonNullable<ProjectSliceOf<Id>>;
  /** The slice a fixed application leaves, which holds no daily intent; absent when it has none. */
  readonly cleared?: () => NonNullable<ProjectSliceOf<Id>>;
  /** The folders it writes under a project root, as path segments. */
  readonly folders: ReadonlyArray<ReadonlyArray<string>>;
  /** How an application delivers one member, after the member's name. */
  readonly delivery: string;
  /** What adoption says about one member it copies without a link. */
  readonly adoption?: (name: string) => string;
};

const sameResource = (left: SourceResource, right: SourceResource) =>
  left.sourceRegistrationId === right.sourceRegistrationId && left.name === right.name;

/** Each extension's part of a profile. */
export const profileParts: { readonly [Id in ExtensionId]: ProfilePart<Id> } = {
  docs: {
    projectOnly: {
      apply:
        "Docs need a project target. Choose a project or explicitly remove docs from this profile before user application.",
      adopt:
        "Docs require a project attachment. Choose a project before adoption; user-only copy cannot mount them.",
      delivery: "blocked, docs require a project target",
    },
    settings: "explicit docs settings",
    holdsSettings: (slice) =>
      slice !== undefined && (slice.attachments.length > 0 || slice.destination !== undefined),
    members: (slice) =>
      (slice?.attachments ?? []).map(({ sourceRegistrationId, name }) => ({
        kind: "docs",
        sourceRegistrationId,
        name,
      })),
    merged: (project, added) => {
      const settings = docsSettingsOf(project.name, project.slice, project.fixed) ?? {
        projectName: project.name,
        attachments: [],
      };
      return docsSliceOf({
        ...settings,
        attachments: [
          ...settings.attachments,
          ...added.filter(
            (resource) => !settings.attachments.some((held) => sameResource(held, resource)),
          ),
        ],
      });
    },
    cleared: () => ({ attachments: [] }),
    folders: [[".tack", "docs"]],
    delivery: "project docs mounts",
  },
  scripts: {
    holdsSettings: () => false,
    members: () => [],
    folders: [],
    delivery: "available for explicit script run; never executed by profile operations",
    adoption: (name) => `Script ${name}: explicit run only; no pick, attachment or execution.`,
  },
};
