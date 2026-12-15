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
 * user's own, as for a project at the home folder, or one Tack cannot check because the home folder
 * is unknown: nothing was written.
 */
export class SharedHookFileError extends Schema.TaggedError<SharedHookFileError>()(
  "SharedHookFileError",
  {
    code: Schema.Literals([
      "shared-hook-file-unsupported",
      "shared-hook-file-is-user-file",
      "shared-hook-file-home-unknown",
    ]),
    message: Schema.String,
  },
) {}

/** A request to turn one adapter's shared hook file on or off for one project. */
export type SharedHookFileRequest = {
  readonly projectName: string;
  readonly adapter: AdapterId;
};

/**
 * Turning the file on, with the operator's home folder, whose hook file no project may share: an
 * unknown home is refused, never taken as no conflict. Turning it off needs no home.
 */
export type SharedHookFileSwitch =
  | { readonly enabled: true; readonly home: string | undefined }
  | { readonly enabled: false };

/** The project's own hook file for an adapter without a shared one, named in the refusal. */
const privateFileText = (descriptor: AdapterDescriptor) =>
  descriptor.projectHookSettings === undefined
    ? `Tack writes no hook for ${descriptor.id} in a project.`
    : `Its project hooks go to each root's ${descriptor.projectHookSettings.join("/")}, which stays out of commits.`;

/**
 * Refuses an adapter without a shared hook file, a project that cannot take the change, and, to
 * turn it on, a root whose shared hook file is the user's own or a home folder Tack does not know.
 */
const requireSharedHookFile = Effect.fnUntraced(function* (
  state: State,
  { projectName, adapter }: SharedHookFileRequest,
  change: SharedHookFileSwitch,
) {
  yield* requireChoiceNamespace(state, { _tag: "project", projectName });
  const descriptor = adapterDescriptor(adapter);
  if (descriptor.sharedProjectHookSettings === undefined)
    return yield* new SharedHookFileError({
      code: "shared-hook-file-unsupported",
      message: `${adapter} has no hook file a team commits that Tack writes. ${privateFileText(descriptor)}`,
    });
  if (change.enabled === false) return undefined;
  if (change.home === undefined)
    return yield* new SharedHookFileError({
      code: "shared-hook-file-home-unknown",
      message: `Tack does not know your home folder, so it cannot tell whether project ${projectName} has a root there, whose ${adapter} hook file is your own. Set HOME, then try again.`,
    });
  const userFile = hookSettingsPath(adapter, { _tag: "user", canonicalPath: change.home });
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
  change: SharedHookFileSwitch,
) {
  const { projectName, adapter } = request;
  const { enabled } = change;
  // Project roots are canonical, so the home folder is compared as one.
  const fileSystem = yield* FileSystem.FileSystem;
  const canonical: SharedHookFileSwitch =
    change.enabled === false || change.home === undefined
      ? change
      : {
          enabled: true,
          home: yield* fileSystem
            .realPath(change.home)
            .pipe(Effect.orElseSucceed(() => change.home)),
        };
  return yield* writer.checkpoint((state) =>
    Effect.gen(function* () {
      yield* requireSharedHookFile(state, request, canonical);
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
