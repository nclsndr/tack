import type {
  ExtensionId,
  MountRequests,
  MountScope,
  SlotProject,
  KindEntry,
  SourceResource,
} from "@tackup/definitions";
import { Effect, Path } from "effect";
import { managedMountsOf, ownerOf, type MountLink } from "../../domain/links/mount-schema.ts";
import { mountedKinds, resourceKinds } from "../../domain/resources/kinds.ts";
import type { ResolvedProfileLayer } from "../../domain/choices/profile-layer.ts";
import type { Catalog } from "../../domain/sources/catalog-schema.ts";
import type { State } from "../../domain/state/state-schema.ts";
import { projectLifecycle } from "../../domain/projects/project-schema.ts";
import { kindEntriesOf, slotProjectOf } from "../extensions/slot-input.ts";
import { planIgnoreFiles, planMountActions } from "./mount-links.ts";

const resourceKey = (resource: SourceResource) =>
  `${resource.sourceRegistrationId}\u0000${resource.name}`;

/** Whether a mount is of the scope's project and source, when the scope names them. */
const inScope = (scope: MountScope, mount: MountLink) =>
  (scope.projectName === undefined || scope.projectName === mount.projectName) &&
  (scope.sourceRegistrationId === undefined ||
    scope.sourceRegistrationId === mount.resource.sourceRegistrationId);

/** The question an extension's mounts slot answers: which mounts its projects want. */
type MountRequestsOf<Id extends ExtensionId> = (input: {
  readonly projects: ReadonlyArray<SlotProject<Id>>;
  readonly entries: ReadonlyArray<KindEntry>;
  readonly scope: MountScope;
}) => MountRequests;

/**
 * Plans the mounts one extension asks for against the mounts recorded for it within the scope:
 * the extension says which mounts each active project wants, and the core mount planner, which
 * holds every link proof, plans them.
 */
export const planRequestedMounts = Effect.fnUntraced(function* <Id extends ExtensionId>(
  state: State,
  catalog: Catalog,
  layers: ReadonlyArray<ResolvedProfileLayer>,
  scope: MountScope,
  owner: Id,
  requestsOf: MountRequestsOf<Id>,
) {
  const path = yield* Path.Path;
  const wanted = requestsOf({
    projects: state.data.projects
      .filter((project) => projectLifecycle(project) === "active")
      .map((project) => slotProjectOf(state, layers, owner, project)),
    entries: kindEntriesOf(catalog, owner),
    scope,
  });
  const kind = mountedKinds.find((candidate) => resourceKinds[candidate].owner === owner);
  // Coverage skip: only an extension whose kind mounts fills the mounts slot.
  /* v8 ignore next -- @preserve */
  if (kind === undefined) return yield* Effect.die(`${owner} owns no mounted kind`);
  const retained = new Set(wanted.retained.map(resourceKey));
  // A layer leaves out a member it cannot read, so its mount is kept as an attached one's would be.
  const unresolved = new Set(
    layers.flatMap(({ namespace, resolution }) =>
      namespace._tag === "project" && resolution !== "complete" ? [namespace.projectName] : [],
    ),
  );
  const unreadable = (resource: SourceResource) =>
    catalog.unhealthySources.some(
      ({ registration }) => registration.id === resource.sourceRegistrationId,
    ) ||
    catalog.quarantined.some(
      (item) =>
        item.sourceRegistrationId === resource.sourceRegistrationId &&
        item.address?.kind === kind &&
        item.address.name === resource.name,
    );
  const actions = yield* planMountActions({
    desired: wanted.requests.map((request) => ({
      projectName: request.projectName,
      root: request.root,
      resource: { kind, ...request.resource },
      destinationPath: path.join(request.root, ...request.destination),
      sourceDirectoryPath: request.sourceDirectoryPath,
    })),
    owned: managedMountsOf(state.data.links).filter(
      (mount) => ownerOf(mount) === owner && inScope(scope, mount),
    ),
    retained: (evidence) =>
      retained.has(resourceKey(evidence.resource)) ||
      (unresolved.has(evidence.projectName) && unreadable(evidence.resource)),
  });
  const ignoreFiles = yield* planIgnoreFiles(actions);
  return {
    actions,
    issues: wanted.issues,
    ...(ignoreFiles.length === 0 ? {} : { ignoreFiles }),
    kind: "mount-plan" as const,
    owner,
    complete: wanted.issues.length === 0 && actions.every((action) => action.action !== "conflict"),
  };
});
