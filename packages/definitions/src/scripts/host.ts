import { Context, type Effect, type PlatformError } from "effect";
import type { HostError, StateHandle } from "../extension/host.ts";
import type { OperatorRunRequest, RunTarget } from "./run.ts";

/** One declared script of the catalog: its address, its file and the source that declares it. */
export type ScriptEntryView = {
  readonly address: OperatorRunRequest["address"];
  readonly sourcePath: string;
  readonly filePath: string;
  readonly description: string;
};

/** What the core lets the scripts extension read. */
export class ScriptsHost extends Context.Service<
  ScriptsHost,
  {
    /**
     * The script API a running Tack gives scripts: the package name scripts import, its
     * declarations, and the Tack version that provides it.
     */
    readonly scriptApi: {
      readonly packageName: string;
      readonly declarations: string;
      readonly version: string;
    };
    /** The core's failure for a source file it could not access while `operation` ran. */
    sourceFileFailure(
      this: void,
      operation: string,
      path: string,
      error: PlatformError.PlatformError,
    ): HostError;
    /** Reads the state once; fails as the core does, with `StateNotInitializedError` when none exists. */
    requireState(this: void, state: StateHandle): Effect.Effect<void, HostError>;
    /** The state directory, which holds the run history, whether or not the state exists. */
    stateDirectory(this: void, state: StateHandle): Effect.Effect<string, HostError>;
    /**
     * The folder of the source a target names, by the target grammar: a path as written, without
     * reading state; a registration ID or a label, its registered folder, read-only. A one-word
     * label that no registration carries falls back to the folder `./word`.
     */
    sourceFolder(this: void, state: StateHandle, target: string): Effect.Effect<string, HostError>;
    /** Whether a project of that name is registered. */
    projectRegistered(
      this: void,
      state: StateHandle,
      projectName: string,
    ): Effect.Effect<boolean, HostError>;
    /**
     * Resolves an operator's reference to one declared script, as every command resolves one. A
     * refusal suggests `command` with each candidate, followed by `flags`.
     */
    resolveScript(
      this: void,
      state: StateHandle,
      reference: string,
      command: string,
      flags?: ReadonlyArray<string>,
    ): Effect.Effect<ScriptEntryView, HostError>;
    /** The healthy scripts declared at one exact address, and whether two sources declare it. */
    scriptsAt(
      this: void,
      state: StateHandle,
      address: OperatorRunRequest["address"],
    ): Effect.Effect<
      { readonly entries: ReadonlyArray<ScriptEntryView>; readonly duplicated: boolean },
      HostError
    >;
    /**
     * The active targets a project or user selector names from `cwd`, as other commands select
     * them; a root being removed is not one.
     */
    selectTargets(
      this: void,
      state: StateHandle,
      selector: Exclude<OperatorRunRequest["selector"], { readonly _tag: "bare" }>,
      cwd: string,
    ): Effect.Effect<ReadonlyArray<RunTarget>, HostError>;
    /** The deepest active registered root containing `lookup`, and the canonical lookup. */
    containingRoot(
      this: void,
      state: StateHandle,
      lookup: string,
    ): Effect.Effect<
      {
        readonly canonicalCwd: string;
        readonly containing?: { readonly projectName: string; readonly root: string };
      },
      HostError
    >;
  }
>()("@tackup/definitions/ScriptsHost") {}
