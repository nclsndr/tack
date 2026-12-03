import {
  docsSettingsOf,
  type KindEntry,
  type MountRequest,
  type MountRequestIssue,
  type MountRequests,
  type MountScope,
  type SlotProject,
  type SourceResource,
} from "@tackup/definitions";
import { docsMountDirectory } from "./docs-resource.ts";

/** Whether a docs resource is of the scope's source, when the scope names one. */
const ofScopeSource = (scope: MountScope, resource: SourceResource) =>
  scope.sourceRegistrationId === undefined ||
  resource.sourceRegistrationId === scope.sourceRegistrationId;

const sameResource = (left: SourceResource, right: SourceResource) =>
  left.sourceRegistrationId === right.sourceRegistrationId && left.name === right.name;

/**
 * The mounts each project's attached docs want, one per resource and root, from the catalog's
 * healthy docs entries. An attached resource the catalog lacks is an issue, and its recorded mounts
 * are retained; the core plans the rest against the mounts it recorded.
 */
export const docsMountRequests = (input: {
  readonly projects: ReadonlyArray<SlotProject<"docs">>;
  readonly entries: ReadonlyArray<KindEntry>;
  readonly scope: MountScope;
}): MountRequests => {
  const { scope } = input;
  const wanted = input.projects.flatMap((project) => {
    const settings = docsSettingsOf(project.name, project.slice, project.fixed, project.layered);
    if (settings === undefined) return [];
    if (scope.projectName !== undefined && project.name !== scope.projectName) return [];
    return settings.attachments
      .filter((attachment) => ofScopeSource(scope, attachment))
      .map((resource) => ({
        resource,
        rooted: project.roots.length > 0,
        entry: input.entries.find((entry) => sameResource(entry, resource)),
        requests: (directoryPath: string) =>
          project.roots.map((root): MountRequest => ({
            projectName: project.name,
            root,
            resource,
            destination: [
              docsMountDirectory(settings),
              resource.sourceRegistrationId,
              resource.name,
            ],
            sourceDirectoryPath: directoryPath,
          })),
      }));
  });
  const unavailable = wanted.filter(({ entry }) => entry === undefined);
  return {
    requests: wanted.flatMap(({ entry, requests }) =>
      entry === undefined ? [] : requests(entry.directoryPath),
    ),
    issues: unavailable.map(({ resource }): MountRequestIssue => ({
      code: "docs-resource-unavailable",
      message: `${resource.sourceRegistrationId}/${resource.name} is unavailable; its existing links are retained.`,
      subject: { resource },
    })),
    // A project without roots retains nothing, as no mount of it could be planned.
    retained: unavailable.flatMap(({ resource, rooted }) => (rooted ? [resource] : [])),
  };
};
