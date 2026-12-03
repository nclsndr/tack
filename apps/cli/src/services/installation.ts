import { Context, Effect } from "effect";
import type { InstallKind, PayloadPackage, UnsupportedManager } from "../domain/self/packages.ts";

/** The variable that selects an import step to crash at, for tests; a published package ignores it. */
export const crashAtVariable = "TACK_IMPORT_CRASH_AT";

/** What a built-ins prune needs: the operator home and the agent link folders. */
export type BuiltInsPruneRequest = {
  readonly home: string;
  readonly folders: ReadonlyArray<string>;
};

/**
 * How the running Tack was installed, and the chores only an installed copy has. A host without a
 * real install, such as the in-memory browser build, provides its own facts.
 */
export class Installation extends Context.Service<
  Installation,
  {
    readonly kind: InstallKind;
    /** The global package manager this run was installed with, when Tack cannot extend its install. */
    readonly unsupportedManager?: UnsupportedManager;
    /** What this run finds of a payload package, read again on each call. */
    readonly payloadPackage: (packageName: string) => Effect.Effect<PayloadPackage>;
    /**
     * After a package run applies a sync, removes the built-ins copies that neither this version
     * nor a link in the folders needs. Absent when this run keeps no built-ins copies.
     */
    readonly pruneBuiltIns?: (request: BuiltInsPruneRequest) => Effect.Effect<void>;
    /** Ends the process at a named import step when a crash-recovery test asks for it. */
    readonly crashPoint: (step: string) => Effect.Effect<void>;
  }
>()("tack/cli/services/installation/Installation") {}
