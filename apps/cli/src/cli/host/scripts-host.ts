import { type ScriptEntryView, ScriptsHost, type StateHandle } from "@tackup/definitions";
import { Effect, Layer } from "effect";
import {
  type CatalogEntry,
  isEntryOfKind,
  resourceAddressIdentity,
} from "../../domain/sources/catalog-schema.ts";
import { resolveStateDirectory, type StateOptions } from "../../services/state-store.ts";
import { scriptApiDeclarations } from "../../domain/execution/script-api-declarations.ts";
import { publishedPackageName } from "@tackup/definitions";
import { sourceFileFailure } from "../../features/sources/source.ts";
import { tackVersion } from "../../version.ts";
import { emptyState } from "../../domain/state/state-schema.ts";
import { resolveSourceFolder } from "../../features/sources/source-reference.ts";
import {
  linkTargetsOf,
  resolveContainingRoot,
  selectTargets,
} from "../../features/projects/project.ts";
import {
  makeCommandSnapshot,
  readInvocationSnapshot,
  resolveInvocationCatalog,
} from "../../features/snapshot/command-snapshot.ts";
import {
  ResourceReferenceError,
  resolveResourceReference,
} from "../../features/sources/resource-reference.ts";

/** The state options the core handed the scripts extension as an opaque handle. */
const optionsOf = (handle: StateHandle): StateOptions => handle;

/** A script entry of the catalog as the scripts extension reads it. */
const viewOf = (entry: Extract<CatalogEntry, { readonly address: { readonly kind: "script" } }>) =>
  ({
    address: entry.address,
    sourcePath: entry.sourcePath,
    filePath: entry.filePath,
    description: entry.description,
  }) satisfies ScriptEntryView;

/**
 * The core's side of the scripts host. Every answer runs in the context of the run that asks it,
 * so it reads that run's services, its state snapshot included.
 */
export const ScriptsHostLive = Layer.succeed(
  ScriptsHost,
  (() => {
    const inRun = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- An extension asks its host only inside a core run, whose context holds every core service an answer reads.
      effect as Effect.Effect<A, E>;
    const stateOf = (handle: StateHandle) =>
      Effect.map(readInvocationSnapshot(optionsOf(handle)), (snapshot) => snapshot.state);
    return {
      scriptApi: {
        packageName: publishedPackageName,
        declarations: scriptApiDeclarations,
        version: tackVersion,
      },
      sourceFileFailure: (operation, path, error) => sourceFileFailure(operation, path)(error),
      requireState: (handle) => inRun(Effect.asVoid(readInvocationSnapshot(optionsOf(handle)))),
      stateDirectory: (handle) => inRun(resolveStateDirectory(optionsOf(handle))),
      sourceFolder: (handle, target) =>
        inRun(
          resolveSourceFolder(
            readInvocationSnapshot(optionsOf(handle)).pipe(
              // No state yet registers nothing, so a one-word target falls back to its folder.
              Effect.catchTag("StateNotInitializedError", () => makeCommandSnapshot(emptyState())),
              Effect.flatMap((snapshot) => snapshot.sourceInspections),
            ),
            target,
          ).pipe(Effect.map(({ folder }) => folder)),
        ),
      projectRegistered: (handle, projectName) =>
        inRun(
          Effect.map(stateOf(handle), (state) =>
            state.data.projects.some((project) => project.name === projectName),
          ),
        ),
      resolveScript: (handle, reference, command, flags) =>
        inRun(
          Effect.gen(function* () {
            const entry = yield* resolveResourceReference(
              yield* resolveInvocationCatalog(optionsOf(handle)),
              reference,
              ["script"],
              command,
              undefined,
              flags,
            );
            // Coverage skip: the reference resolves only scripts; this narrows the type for the compiler.
            /* v8 ignore next -- @preserve */
            if (isEntryOfKind(entry, "script") === false)
              return yield* new ResourceReferenceError({
                code: "resource-not-found",
                message: `No script matches ${reference}.`,
                candidates: [],
              });
            return viewOf(entry);
          }),
        ),
      scriptsAt: (handle, address) =>
        inRun(
          Effect.map(resolveInvocationCatalog(optionsOf(handle)), (catalog) => {
            const identity = resourceAddressIdentity(address);
            return {
              duplicated: catalog.quarantined.some(
                (entry) =>
                  entry.address !== undefined &&
                  resourceAddressIdentity(entry.address) === identity &&
                  entry.code === "resource-address-duplicate",
              ),
              entries: catalog.entries
                .filter((entry) => isEntryOfKind(entry, "script"))
                .filter((entry) => resourceAddressIdentity(entry.address) === identity)
                .map(viewOf),
            };
          }),
        ),
      selectTargets: (handle, selector, cwd) =>
        inRun(
          Effect.gen(function* () {
            const selection = yield* selectTargets(yield* stateOf(handle), optionsOf(handle), {
              cwd,
              selector,
            });
            return linkTargetsOf(selection).map((target) =>
              target._tag === "user"
                ? { _tag: "user" as const, canonicalPath: target.canonicalPath }
                : {
                    _tag: "project-root" as const,
                    canonicalPath: target.canonicalPath,
                    projectName: target.projectName,
                  },
            );
          }),
        ),
      containingRoot: (handle, lookup) =>
        inRun(
          Effect.gen(function* () {
            const { canonicalCwd, containing } = yield* resolveContainingRoot(
              yield* stateOf(handle),
              lookup,
            );
            return {
              canonicalCwd,
              ...(containing === undefined
                ? {}
                : { containing: { projectName: containing.projectName, root: containing.root } }),
            };
          }),
        ),
    } satisfies ScriptsHost["Service"];
  })(),
);
