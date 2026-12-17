import { compareCodeUnits, projectFoldersIn } from "@tackup/definitions";
import { Effect, FileSystem, Path, Schema } from "effect";
import type { LinkEvidence } from "../../domain/links/link-record-schema.ts";
import type { ManagedLinkTarget } from "../../domain/links/managed-link-schema.ts";
import { ProjectRecordSchema, projectRecordView } from "../../domain/projects/project-schema.ts";
import { SyncApplicationSchema, SyncPlanSchema } from "../../domain/reconciliation/sync-schema.ts";
import type { State } from "../../domain/state/state-schema.ts";
import {
  resolveStateDirectory,
  type StateMutation,
  type StateOptions,
} from "../../services/state-store.ts";
import {
  ProjectNotFoundError,
  ProjectStorageError,
  validateProjectName,
} from "../projects/project.ts";
import {
  applySyncPlan,
  planSync,
  type SyncApplication,
  type SyncPlan,
} from "../reconciliation/sync-command.ts";
import { makeCommandSnapshot, readInvocationSnapshot } from "../snapshot/command-snapshot.ts";
import { refuseTakenGeneratedNames } from "../sources/catalog.ts";
import { withCommandWriter } from "../writer/recovered-writer.ts";
import { changes, deliveryOf } from "./project-add.ts";

/** Reports a new name another registered project has. */
export class ProjectNameTakenError extends Schema.TaggedError<ProjectNameTakenError>()(
  "ProjectNameTakenError",
  {
    code: Schema.Literal("project-name-taken"),
    projectName: Schema.String,
    newName: Schema.String,
  },
) {}

/**
 * Reports a folder an extension keeps a project's files in that exists already under the new name,
 * while the project's own folder there still holds files.
 */
export class ProjectFolderTakenError extends Schema.TaggedError<ProjectFolderTakenError>()(
  "ProjectFolderTakenError",
  {
    code: Schema.Literal("project-folder-taken"),
    projectName: Schema.String,
    newName: Schema.String,
    path: Schema.String,
  },
) {}

/** One folder an extension keeps the project's files in, and the folder of the new name. */
const MovedFolderSchema = Schema.Struct({ from: Schema.String, to: Schema.String });

type MovedFolder = typeof MovedFolderSchema.Type;

/** What a rename reports, whether previewed or applied. */
const renamingFields = {
  previousName: Schema.String,
  renamed: Schema.Boolean,
  project: ProjectRecordSchema,
};

/**
 * The `project rename` preview: the project under its new name, the name it has, whether `--apply`
 * renames it, the extension folders that move with it, and the sync of the project `--apply` runs.
 */
export const ProjectRenamePlanSchema = Schema.Struct({
  kind: Schema.Literal("project-rename-plan"),
  ...renamingFields,
  movedFolders: Schema.Array(MovedFolderSchema).annotate({
    description:
      "The folders the extensions keep the project's files in, such as its docs reviews, that --apply moves to the new name. A folder already under the new name, as an interrupted rename leaves it, is not listed.",
  }),
  delivery: SyncPlanSchema.annotate({
    description:
      "The sync of the project under its new name that --apply runs after renaming it, as `sync --project NAME` plans it: its guidance skills under the new name.",
  }),
});

/**
 * The `project rename` payload: the project under its new name, the name it had, whether anything
 * changed, the extension folders that moved with it, and the sync of the project that followed.
 */
export const ProjectRenamePayloadSchema = Schema.Struct({
  kind: Schema.Literal("project-rename"),
  ...renamingFields,
  movedFolders: Schema.Array(MovedFolderSchema).annotate({
    description:
      "The folders the extensions keep the project's files in, such as its docs reviews, moved to the new name. A folder already under the new name, as an interrupted rename leaves it, is not listed.",
  }),
  delivery: SyncPlanSchema.annotate({
    description:
      "The sync of the project under its new name that ran after renaming it, as `sync --project NAME` plans it.",
  }),
  delivered: SyncApplicationSchema.annotate({
    description: "What applying that sync changed.",
  }),
});

/** What renaming one project reports, before its sync. */
type ProjectRenaming = Omit<
  typeof ProjectRenamePayloadSchema.Type,
  "kind" | "delivery" | "delivered"
>;

/**
 * What `project rename` did or would do:
 * - `preview`: the rename and the sync its `--apply` runs; `writes` says whether that `--apply`
 *   would change anything.
 * - `renamed`: the rename, then the sync of the project under its new name.
 */
export type ProjectRenameExecution =
  | {
      readonly _tag: "preview";
      readonly renaming: ProjectRenaming;
      readonly delivery: SyncPlan;
      readonly writes: boolean;
    }
  | {
      readonly _tag: "renamed";
      readonly renaming: ProjectRenaming;
      readonly delivery: { readonly plan: SyncPlan; readonly applied: SyncApplication };
    };

/** A link target with the project's new name, when it belongs to the project. */
const renamedTarget = (target: ManagedLinkTarget, from: string, to: string): ManagedLinkTarget =>
  target._tag === "project-root" && target.projectName === from
    ? { ...target, projectName: to }
    : target;

const renamedLink = <Link extends LinkEvidence>(link: Link, from: string, to: string): Link => ({
  ...link,
  target: renamedTarget(link.target, from, to),
});

/**
 * The state with every record of the name `from` under `to`: the registration, which holds the
 * project's picks, profile layers, project hooks setting and extension settings, the link records and
 * settings entry records of its roots, and its fixed profile application. No prepared action is
 * renamed: the writer settles them before a rename, and planning reads none.
 */
const renamedState = (state: State, from: string, to: string): State => {
  const { profileApplications } = state.data;
  return {
    ...state,
    data: {
      ...state.data,
      projects: state.data.projects
        .map((project) => (project.name === from ? { ...project, name: to } : project))
        .sort((left, right) => compareCodeUnits(left.name, right.name)),
      links: state.data.links.map((link) => renamedLink(link, from, to)),
      ...(state.data.settingsEntries === undefined
        ? {}
        : {
            settingsEntries: state.data.settingsEntries.map((record) => ({
              ...record,
              target: renamedTarget(record.target, from, to),
            })),
          }),
      ...(profileApplications === undefined
        ? {}
        : {
            profileApplications: profileApplications.map((application) =>
              application.namespace._tag === "project" && application.namespace.projectName === from
                ? { ...application, namespace: { _tag: "project", projectName: to } }
                : application,
            ),
          }),
    },
  };
};

const storageFailure = (operation: string, path: string) => (error: { readonly message: string }) =>
  new ProjectStorageError({
    code: "project-access-failed",
    message: error.message,
    operation,
    path,
  });

/**
 * The folders the extensions keep the project's files in that move to the new name's, whether the
 * extension is on or off. A folder that holds nothing under the old name stays as it is, so a rename
 * that stopped after moving them finishes. It refuses when the new name holds a folder the old one
 * also holds.
 */
const folderMoves = Effect.fnUntraced(function* (
  stateDirectory: string,
  request: { readonly name: string; readonly newName: string },
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const exists = (path: string) =>
    fileSystem.exists(path).pipe(Effect.mapError(storageFailure("inspect project folder", path)));
  const present = yield* Effect.filter(
    projectFoldersIn(stateDirectory).map((folderOf): MovedFolder => ({
      from: folderOf(request.name),
      to: folderOf(request.newName),
    })),
    (folder) => exists(folder.from),
  );
  const taken = (yield* Effect.filter(present, (folder) => exists(folder.to)))[0];
  if (taken !== undefined)
    return yield* new ProjectFolderTakenError({
      code: "project-folder-taken",
      projectName: request.name,
      newName: request.newName,
      path: taken.to,
    });
  return present;
});

/**
 * Renames a registered project in `state`, and with `move` moves the folders the extensions keep
 * under its name. It refuses an unknown name, a new name another project has, an invalid one, or
 * one whose extension folders exist already. The folders move before the state is written: a
 * rename that stops between the two leaves the folders under the new name and the project under
 * the old one, and running it again finishes it.
 */
const renamingProject =
  (
    stateDirectory: string,
    request: { readonly name: string; readonly newName: string },
    move: boolean,
  ) =>
  (state: State) =>
    Effect.gen(function* () {
      const project = state.data.projects.find((candidate) => candidate.name === request.name);
      if (project === undefined)
        return yield* new ProjectNotFoundError({
          code: "project-not-found",
          projectName: request.name,
        });
      const newName = yield* validateProjectName(request.newName);
      const renamed = newName !== request.name;
      if (renamed && state.data.projects.some((candidate) => candidate.name === newName))
        return yield* new ProjectNameTakenError({
          code: "project-name-taken",
          projectName: request.name,
          newName,
        });
      const movedFolders = renamed
        ? yield* folderMoves(stateDirectory, { name: request.name, newName })
        : [];
      if (move) {
        const fileSystem = yield* FileSystem.FileSystem;
        yield* Effect.forEach(movedFolders, (folder) =>
          fileSystem
            .rename(folder.from, folder.to)
            .pipe(Effect.mapError(storageFailure("move project folder", folder.from))),
        );
      }
      return {
        state: renamed ? renamedState(state, request.name, newName) : state,
        value: {
          previousName: request.name,
          renamed,
          project: projectRecordView({ ...project, name: newName }),
          movedFolders,
        },
      } satisfies StateMutation<ProjectRenaming>;
    });

/**
 * Previews renaming a registered project, and renames it with `apply`, keeping everything recorded
 * under its name: its roots, picks, profile layers, extension settings, links and fixed profile
 * application, and the folders the extensions keep under its name, such as its docs
 * reviews. The links on disk do not hold the name, so none changes. Then it syncs the project under
 * its new name, as `project add` does, in the same writer session: that writes its guidance skills,
 * whose folder and text name the project, and points its link there. A refusal changes nothing.
 */
export const renameProject = Effect.fnUntraced(function* (
  stateOptions: StateOptions,
  request: { readonly name: string; readonly newName: string; readonly apply: boolean },
) {
  const cwd = (yield* Path.Path).resolve(".");
  const stateDirectory = yield* resolveStateDirectory(stateOptions);
  if (request.apply === false) {
    const snapshot = yield* readInvocationSnapshot(stateOptions);
    const staged = yield* renamingProject(stateDirectory, request, false)(snapshot.state);
    const delivery = yield* planSync(
      stateOptions,
      deliveryOf(cwd, staged.value.project.name),
      yield* makeCommandSnapshot(staged.state, snapshot),
    );
    const preview: ProjectRenameExecution = {
      _tag: "preview",
      renaming: staged.value,
      delivery,
      writes: staged.value.renamed || changes(delivery),
    };
    return preview;
  }
  return yield* withCommandWriter(stateOptions, (writer, snapshot) =>
    Effect.gen(function* () {
      // The sync after the rename would refuse a skill named like a generated one: refuse first.
      yield* refuseTakenGeneratedNames(yield* snapshot.catalog);
      const renaming = yield* writer.checkpoint(renamingProject(stateDirectory, request, true));
      const plan = yield* planSync(
        stateOptions,
        deliveryOf(cwd, renaming.project.name),
        yield* makeCommandSnapshot(writer.current(), snapshot),
      );
      const renamed: ProjectRenameExecution = {
        _tag: "renamed",
        renaming,
        delivery: { plan, applied: yield* applySyncPlan(writer, plan) },
      };
      return renamed;
    }),
  );
});
