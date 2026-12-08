import {
  docsSettingsOf,
  type MountRequest,
  type MountRequestInput,
  type MountRequestIssue,
  type MountRequests,
  type MountScope,
  type SourceResource,
} from "@tackup/definitions";
import { docsMountPaths, unmountableDocs } from "./docs-resource.ts";

/** Whether a docs resource is of the scope's source, when the scope names one. */
const ofScopeSource = (scope: MountScope, resource: SourceResource) =>
  scope.sourceRegistrationId === undefined ||
  resource.sourceRegistrationId === scope.sourceRegistrationId;

const sameResource = (left: SourceResource, right: SourceResource) =>
  left.sourceRegistrationId === right.sourceRegistrationId && left.name === right.name;

/**
 * The mounts each project's attached docs want, one per resource and root, from the catalog's
 * healthy docs entries, each at its source label and name. An attached resource the catalog lacks,
 * or one without a mount path of its own, is an issue, and its recorded mounts are retained; the
 * core plans the rest against the mounts it recorded.
 */
export const docsMountRequests = (input: MountRequestInput<"docs">): MountRequests => {
  const { scope } = input;
  const wanted = input.projects.flatMap((project) => {
    const settings = docsSettingsOf(project.name, project.slice, project.fixed, project.layered);
    if (settings === undefined) return [];
    if (scope.projectName !== undefined && project.name !== scope.projectName) return [];
    return docsMountPaths(settings, input.labels)
      .filter((mount) => ofScopeSource(scope, mount.resource))
      .map((mount) => ({
        project,
        mount,
        entry: input.entries.find((entry) => sameResource(entry, mount.resource)),
      }));
  });
  const blocked = wanted.flatMap(({ project, mount, entry }) => {
    const { resource } = mount;
    const issue = (code: string, message: string): MountRequestIssue => ({
      code,
      message,
      subject: { resource },
    });
    if (entry === undefined)
      return [
        {
          project,
          issue: issue(
            "docs-resource-unavailable",
            `${resource.sourceRegistrationId}/${resource.name} is unavailable; its existing links are retained.`,
          ),
        },
      ];
    if (mount._tag === "mount") return [];
    const error = unmountableDocs(mount);
    return [
      { project, issue: issue(error.code, `${error.message} Its existing links are retained.`) },
    ];
  });
  return {
    requests: wanted.flatMap(({ project, mount, entry }) =>
      entry === undefined || mount._tag !== "mount"
        ? []
        : project.roots.map((root): MountRequest => ({
            projectName: project.name,
            root,
            resource: mount.resource,
            destination: mount.segments,
            sourceDirectoryPath: entry.directoryPath,
          })),
    ),
    issues: blocked.map(({ issue }) => issue),
    // A project without roots retains nothing, as no mount of it could be planned.
    retained: blocked.flatMap(({ project, issue }) =>
      project.roots.length > 0 ? [issue.subject.resource] : [],
    ),
  };
};
