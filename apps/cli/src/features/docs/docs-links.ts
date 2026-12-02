import { Effect, Path } from "effect";
import type { State } from "../../domain/state/state-schema.ts";
import type { Catalog } from "../../domain/sources/catalog-schema.ts";
import { docsSettingsFor } from "../../domain/state/state-intent.ts";
import { docsResourceIdentity } from "../../domain/docs/docs-schema.ts";
import {
  managedMountsOf,
  type MountIssue,
  type MountLink,
} from "../../domain/links/mount-schema.ts";
import { planMountActions } from "../links/mount-links.ts";
import { activeProjects } from "../projects/project.ts";
import { docsDestinationPath, findDocsEntry } from "./docs-resource.ts";
/** Limits docs reconciliation to one project, one source, or both; omitted, everything is reconciled. */
export type DocsLinkScope = {
  readonly projectName?: string;
  /** The registration of the one source whose docs mounts are planned, as `sync --source` names it. */
  readonly sourceRegistrationId?: string;
};

/** Whether a docs resource is of the scope's source, when the scope names one. */
const ofScopeSource = (scope: DocsLinkScope, resource: { readonly sourceRegistrationId: string }) =>
  scope.sourceRegistrationId === undefined ||
  resource.sourceRegistrationId === scope.sourceRegistrationId;

/**
 * Plans the docs mounts of the attached docs resources from the registered catalog: docs says which
 * mounts each project wants, and the core mount planner plans them.
 */
export const planDocsLinks = Effect.fnUntraced(function* (
  state: State,
  catalog: Catalog,
  scope: DocsLinkScope = {},
) {
  const path = yield* Path.Path;
  const desired: MountLink[] = [];
  const issues: MountIssue[] = [];
  const keepUnavailable = new Set<string>();
  for (const projectIntent of state.data.projects) {
    const settings = docsSettingsFor(state, projectIntent.name);
    if (settings === undefined) continue;
    if (scope.projectName !== undefined && settings.projectName !== scope.projectName) continue;
    const project = activeProjects(state).find((entry) => entry.name === settings.projectName);
    if (project === undefined) continue;
    for (const resource of settings.attachments.filter((attachment) =>
      ofScopeSource(scope, attachment),
    )) {
      const entry = findDocsEntry(catalog, resource);
      for (const root of project.roots) {
        const destinationPath = docsDestinationPath(path, root, settings, resource);
        if (entry === undefined) {
          keepUnavailable.add(docsResourceIdentity(resource));
          continue;
        }
        desired.push({
          projectName: project.name,
          root,
          resource: { kind: "docs", ...resource },
          destinationPath,
          sourceDirectoryPath: entry.directoryPath,
        });
      }
      if (entry === undefined)
        issues.push({
          code: "docs-resource-unavailable",
          message: `${resource.sourceRegistrationId}/${resource.name} is unavailable; its existing links are retained.`,
          subject: { resource },
        });
    }
  }
  const owned = managedMountsOf(state.data.links).filter(
    (entry) =>
      (scope.projectName === undefined || scope.projectName === entry.projectName) &&
      ofScopeSource(scope, entry.resource),
  );
  const actions = yield* planMountActions({
    desired,
    owned,
    retained: (evidence) => keepUnavailable.has(docsResourceIdentity(evidence.resource)),
  });
  return {
    actions,
    issues,
    kind: "mount-plan" as const,
    owner: "docs" as const,
    complete: issues.length === 0 && actions.every((action) => action.action !== "conflict"),
  };
});
