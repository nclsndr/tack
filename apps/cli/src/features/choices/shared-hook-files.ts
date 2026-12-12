import { Effect, FileSystem, Schema } from "effect";
import { hookSettingsPath, sharedHookSettingsPath } from "../../domain/adapters/adapter-layout.ts";
import { adapterDescriptor } from "../../domain/adapters/adapter.ts";
import {
  AdapterIdSchema,
  type AdapterId,
  type AdapterDescriptor,
} from "../../domain/adapters/adapter-schema.ts";
import { CanonicalPathSchema } from "../../domain/identity/identity-schema.ts";
import { sharedHookFilesOf, withSharedHookFiles } from "../../domain/state/state-intent.ts";
import type { State } from "../../domain/state/state-schema.ts";
import type { StateCheckpointWriter } from "../../services/state-store.ts";
import { requireChoiceNamespace } from "./choice.ts";

/**
 * The `project share` and `project unshare` payload: the project, the adapter, whether
 * its shared hook file is now on and whether the command changed that, and the file in each root.
 */
export const SharedHookFileChangeSchema = Schema.Struct({
  kind: Schema.Literal("shared-hook-file-change"),
  projectName: Schema.String,
  adapter: AdapterIdSchema,
  enabled: Schema.Boolean,
  changed: Schema.Boolean,
  /** Whether the adapter is enabled: until it is, no sync writes the file. */
  adapterEnabled: Schema.Boolean,
  /** The shared hook file in each root of the project. */
  files: Schema.Array(CanonicalPathSchema),
});

/** What turning a project's shared hook file on or off changed. */
export type SharedHookFileChange = Omit<typeof SharedHookFileChangeSchema.Type, "kind">;

/**
 * Refuses an adapter that has no shared hook file, or a project root whose shared hook file is the
 * user's own, as for a project at the home folder: nothing was written.
 */
export class SharedHookFileError extends Schema.TaggedError<SharedHookFileError>()(
  "SharedHookFileError",
  {
    code: Schema.Literals(["shared-hook-file-unsupported", "shared-hook-file-is-user-file"]),
    message: Schema.String,
  },
) {}

/** A request to turn one adapter's shared hook file on or off for one project. */
export type SharedHookFileRequest = {
  readonly projectName: string;
  readonly adapter: AdapterId;
  /** The operator's canonical home folder, whose hook file no project may share. */
  readonly home?: string;
};

/** The project's own hook file for an adapter without a shared one, named in the refusal. */
const privateFileText = (descriptor: AdapterDescriptor) =>
  descriptor.projectHookSettings === undefined
    ? `Tack writes no hook for ${descriptor.id} in a project.`
    : `Its project hooks go to each root's ${descriptor.projectHookSettings.join("/")}, which stays out of commits.`;

/** Refuses an adapter without a shared hook file, and a project that cannot take the change. */
const requireSharedHookFile = Effect.fnUntraced(function* (
  state: State,
  { projectName, adapter, home }: SharedHookFileRequest,
) {
  yield* requireChoiceNamespace(state, { _tag: "project", projectName });
  const descriptor = adapterDescriptor(adapter);
  if (descriptor.sharedProjectHookSettings === undefined)
    return yield* new SharedHookFileError({
      code: "shared-hook-file-unsupported",
      message: `${adapter} has no hook file a team commits that Tack writes. ${privateFileText(descriptor)}`,
    });
  const userFile =
    home === undefined
      ? undefined
      : hookSettingsPath(adapter, { _tag: "user", canonicalPath: home });
  if (changeOf(state, { projectName, adapter }, false).files.some((file) => file === userFile))
    return yield* new SharedHookFileError({
      code: "shared-hook-file-is-user-file",
      message: `${userFile} is your own ${adapter} hook file, not one a team commits: project ${projectName} has a root at your home folder, so it cannot share its hooks there.`,
    });
  return undefined;
});

/** The change payload, read from the state the command leaves. */
const changeOf = (
  state: State,
  { projectName, adapter }: SharedHookFileRequest,
  changed: boolean,
): SharedHookFileChange => {
  return {
    projectName,
    adapter,
    enabled: sharedHookFilesOf(state.data, { _tag: "project-root", projectName }).includes(adapter),
    changed,
    adapterEnabled: state.data.enabledAdapters.includes(adapter),
    files: state.data.projects
      .filter(({ name }) => name === projectName)
      .flatMap(({ roots }) => roots)
      .map((canonicalPath) =>
        sharedHookSettingsPath(adapter, { _tag: "project-root", canonicalPath }),
      )
      .filter((file) => file !== undefined),
  };
};

/**
 * Turns an adapter's shared hook file on or off for one project: while it is on, each sync writes
 * the project's hooks for that adapter into the file its team may commit, such as Codex's
 * `.codex/hooks.json`; once it is off, the next sync takes Tack's entries out of it. It writes only
 * the project's intent, never a file.
 */
export const setSharedHookFile = Effect.fn("choices.setSharedHookFile")(function* (
  writer: StateCheckpointWriter,
  request: SharedHookFileRequest,
  enabled: boolean,
) {
  const { projectName, adapter } = request;
  // Project roots are canonical, so the home folder is compared as one.
  const fileSystem = yield* FileSystem.FileSystem;
  const home =
    request.home === undefined
      ? undefined
      : yield* fileSystem.realPath(request.home).pipe(Effect.orElseSucceed(() => request.home));
  return yield* writer.checkpoint((state) =>
    Effect.gen(function* () {
      yield* requireSharedHookFile(state, {
        projectName,
        adapter,
        ...(home === undefined ? {} : { home }),
      });
      const current = sharedHookFilesOf(state.data, { _tag: "project-root", projectName });
      const changed = current.includes(adapter) !== enabled;
      const next = changed
        ? withSharedHookFiles(
            state,
            projectName,
            enabled ? [...current, adapter] : current.filter((each) => each !== adapter),
          )
        : state;
      return { state: next, value: changeOf(next, request, changed) };
    }),
  );
});
