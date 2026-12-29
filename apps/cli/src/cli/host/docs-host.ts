import {
  type DocsCatalogView,
  DocsHost,
  type DocsStateReader,
  type StateHandle,
} from "@tackup/definitions";
import { Effect, Layer } from "effect";
import { managedMountsOf, mountLink, type MountLink } from "../../domain/links/mount-schema.ts";
import { requireDefaultSelection } from "../../domain/profiles/profile-application.ts";
import { layersIn, type ResolvedProfileLayer } from "../../domain/choices/profile-layer.ts";
import { projectLifecycle } from "../../domain/projects/project-schema.ts";
import type { Catalog, DocsCatalogEntry } from "../../domain/sources/catalog-schema.ts";
import { sourceLabelsOf } from "../../domain/sources/source-inspection.ts";
import { withProjectSlice } from "../../domain/state/state-intent.ts";
import type { State } from "../../domain/state/state-schema.ts";
import { observeDestination } from "../../services/destination.ts";
import { acquireExclusiveLock, processLockProtocol } from "../../services/exclusive-lock.ts";
import {
  mutateState,
  resolveStateDirectory,
  type StateOptions,
} from "../../services/state-store.ts";
import { payloadRefusal } from "../../features/extensions/extensions.ts";
import { slotProjectOf } from "../../features/extensions/slot-input.ts";
import { commandLine } from "../envelope/command-line.ts";
import { interactiveAllowed, TerminalContext } from "../human/terminal-context.ts";
import { checkDocsParents, classifyDestination } from "../../features/links/link-delivery.ts";
import { planRequestedMounts } from "../../features/links/mount-requests.ts";
import {
  bareSelectionRefusal,
  ProjectNotFoundError,
  resolveContainingRoot,
} from "../../features/projects/project.ts";
import {
  type CommandSnapshot,
  makeCommandSnapshot,
  readInvocationSnapshot,
} from "../../features/snapshot/command-snapshot.ts";
import { referenceFor } from "../../features/sources/resource-reference.ts";
import { sourceQualifier } from "../../domain/references/resource-reference.ts";

/** The state options the core handed the docs extension as an opaque handle. */
const optionsOf = (handle: StateHandle): StateOptions => handle;

/** The docs entries of a catalog and what keeps the others out of it. */
const docsCatalogView = (catalog: Catalog): DocsCatalogView => ({
  entries: catalog.entries
    .filter((entry): entry is DocsCatalogEntry => entry.address.kind === "docs")
    .map((entry) => ({
      sourceRegistrationId: entry.sourceRegistrationId,
      name: entry.address.name,
      sourcePath: entry.sourcePath,
      directoryPath: entry.directoryPath,
      readerConfig: entry.readerConfig,
    })),
  quarantined: catalog.quarantined.flatMap((item) =>
    item.address?.kind === "docs"
      ? [
          {
            sourceRegistrationId: item.sourceRegistrationId,
            name: item.address.name,
            code: item.code,
            message: item.message,
          },
        ]
      : [],
  ),
  unhealthySourceIds: catalog.unhealthySources.map((item) => item.registration.id),
  labels: sourceLabelsOf(catalog.sources ?? []),
  reference: (resource) => referenceFor(catalog, { kind: "docs", ...resource }),
  qualifier: (sourceRegistrationId) => sourceQualifier(catalog, sourceRegistrationId),
});

/** A recorded docs mount as the core's link proofs read it. */
const linkOf = (mount: Parameters<DocsStateReader["mountParents"]>[0]): MountLink => ({
  projectName: mount.projectName,
  root: mount.root,
  resource: { kind: "docs", ...mount.resource },
  destinationPath: mount.destinationPath,
  sourceDirectoryPath: mount.sourceDirectoryPath,
});

/**
 * The core's side of the docs host. Every answer runs in the context of the run that asks it,
 * so it reads that run's services, its state snapshot included.
 */
export const DocsHostLive = Layer.succeed(
  DocsHost,
  (() => {
    const inRun = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- An extension asks its host only inside a core run, whose context holds every core service an answer reads.
      effect as Effect.Effect<A, E>;
    const readerOf = (
      state: State,
      catalog: CommandSnapshot["catalog"],
      layers: ReadonlyArray<ResolvedProfileLayer>,
    ): DocsStateReader => ({
      projects: state.data.projects.map((project) => ({
        ...slotProjectOf(state, layers, "docs", project),
        active: projectLifecycle(project) === "active",
        unresolvedProfiles: layersIn(layers, { _tag: "project", projectName: project.name })
          .filter(({ resolution }) => resolution !== "complete")
          .map(({ reference, profileName, sourcePath }) => ({
            name: reference ?? profileName,
            check:
              reference !== undefined
                ? commandLine("profile-check", reference)
                : sourcePath === undefined
                  ? commandLine("status", "--project", project.name)
                  : commandLine("source-check", sourcePath),
          })),
      })),
      sources: state.data.sources.map((source) => ({
        id: source.id,
        canonicalPath: source.canonicalPath,
      })),
      mounts: managedMountsOf(state.data.links).map((mount) => ({
        projectName: mount.projectName,
        root: mount.root,
        resource: {
          sourceRegistrationId: mount.resource.sourceRegistrationId,
          name: mount.resource.name,
        },
        destinationPath: mount.destinationPath,
        sourceDirectoryPath: mount.sourceDirectoryPath,
      })),
      catalog: inRun(Effect.map(catalog, docsCatalogView)),
      containingRoot: (cwd, projectName) =>
        inRun(
          resolveContainingRoot(state, cwd, projectName === undefined ? {} : { projectName }),
        ).pipe(
          Effect.map(({ canonicalCwd, containing }) => ({
            canonicalCwd,
            ...(containing === undefined
              ? {}
              : { containing: { projectName: containing.projectName, root: containing.root } }),
          })),
        ),
      projectNotFound: (projectName, canonicalCwd) =>
        projectName === undefined
          ? bareSelectionRefusal(["project"], canonicalCwd)
          : new ProjectNotFoundError({ code: "project-not-found", projectName }),
      refuseFixed: (projectName) =>
        requireDefaultSelection(state, { _tag: "project", projectName }),
      mountStatus: (projectName, requestsOf) =>
        inRun(
          Effect.flatMap(catalog, (resolved) =>
            planRequestedMounts(state, resolved, layers, { projectName }, "docs", requestsOf),
          ),
        ).pipe(
          Effect.map((plan) =>
            plan.actions.map((action) => ({
              resource: {
                sourceRegistrationId: action.evidence.resource.sourceRegistrationId,
                name: action.evidence.resource.name,
              },
              destinationPath: action.evidence.destinationPath,
              action: action.action,
              ...(action.action === "conflict" ? { message: action.message } : {}),
            })),
          ),
        ),
      mountParents: (mount) =>
        inRun(checkDocsParents(mountLink(linkOf(mount)), false)).pipe(
          Effect.asVoid,
          Effect.mapError((error) => ({ message: error.message })),
        ),
      mountLinked: (mount) =>
        inRun(
          Effect.flatMap(observeDestination(mount.destinationPath), (observation) =>
            classifyDestination(observation, mountLink(linkOf(mount))),
          ),
        ).pipe(Effect.map((claim) => claim === "linked")),
    });
    return {
      read: (handle) =>
        inRun(
          Effect.gen(function* () {
            const snapshot = yield* readInvocationSnapshot(optionsOf(handle));
            return readerOf(snapshot.state, snapshot.catalog, yield* snapshot.profileLayers);
          }),
        ),
      mutate: (handle, change) =>
        inRun(
          mutateState(optionsOf(handle), (state) =>
            Effect.gen(function* () {
              const snapshot = yield* makeCommandSnapshot(state);
              const { projectName, slice, value } = yield* change(
                readerOf(state, snapshot.catalog, yield* snapshot.profileLayers),
              );
              return { state: withProjectSlice(state, projectName, "docs", slice), value };
            }),
          ),
        ),
      payloadRefusal: (retry) => inRun(payloadRefusal("docs", retry)),
      interactive: () => inRun(Effect.map(TerminalContext, interactiveAllowed)),
      stateDirectory: (handle) => inRun(resolveStateDirectory(optionsOf(handle))),
      lock: (path) => inRun(acquireExclusiveLock(path, processLockProtocol)),
    } satisfies DocsHost["Service"];
  })(),
);
