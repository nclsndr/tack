import { Effect, Schema } from "effect";
import { sharedHookFileIssue } from "../../domain/adapters/adapter-layout.ts";
import { NamespaceSchema } from "../../domain/choices/choice-schema.ts";
import {
  DroppedDocsAttachmentSchema,
  DroppedPickSchema,
  DroppedProfileLayerSchema,
  projectDocsAttachments,
  projectPicks,
} from "../../domain/reconciliation/dropped-intent-schema.ts";
import {
  RemovalPlanSchema,
  RemovalProjectNotFoundError,
  RemovalResultSchema,
} from "../../domain/reconciliation/removal-schema.ts";
import { ProjectNameSchema } from "../../domain/projects/project-schema.ts";
import { profileApplicationFor } from "../../domain/profiles/profile-application.ts";
import { SourceRegistrationIdSchema } from "@tackup/definitions";
import type { State } from "../../domain/state/state-schema.ts";
import type { StateCheckpointWriter, StateOptions } from "../../services/state-store.ts";
import { canonicalHome } from "../file-access.ts";
import { applyRemovalWithWriter, planWithFreedFiles } from "./removal-apply.ts";
import { planRemoval } from "./removal-plan.ts";
import { previewOrApply } from "../writer/recovered-writer.ts";
import {
  KeptHookEntriesSchema,
  keptHookEntries,
} from "../../domain/settings-entries/record-schema.ts";

/** The fixed profile application a removed project drops with it. */
const DroppedProfileApplicationSchema = Schema.Struct({
  namespace: NamespaceSchema,
  profileName: Schema.String,
  sourceRegistrationId: SourceRegistrationIdSchema,
});

/** What removing one whole project deletes, with the cleanup of every link and docs mount it has. */
export const ProjectRemovalPlanSchema = Schema.Struct({
  kind: Schema.Literal("project-removal-plan"),
  version: Schema.Literal(1),
  project: ProjectNameSchema,
  removal: RemovalPlanSchema,
  picks: Schema.Array(DroppedPickSchema),
  docsAttachments: Schema.Array(DroppedDocsAttachmentSchema),
  profileApplication: Schema.optionalKey(DroppedProfileApplicationSchema),
  profileLayers: Schema.Array(DroppedProfileLayerSchema),
  /**
   * The hooks whose settings entries stay in each settings file of the project's roots, running,
   * until the project is registered again, or in the user's own hook file until a sync of the user;
   * absent when there is none.
   */
  hookEntriesKept: Schema.optionalKey(KeptHookEntriesSchema),
});

/** The outcome of applying one project removal plan. */
export const ProjectRemovalResultSchema = Schema.Struct({
  kind: Schema.Literal("project-removal-application"),
  version: Schema.Literal(1),
  project: ProjectNameSchema,
  removal: RemovalResultSchema,
});

/** A validated project removal plan. */
export type ProjectRemovalPlan = typeof ProjectRemovalPlanSchema.Type;

const planFromState = Effect.fnUntraced(function* (
  stateOptions: StateOptions,
  state: State,
  projectName: string,
) {
  const { homeDirectory } = stateOptions;
  const project = state.data.projects.find((candidate) => candidate.name === projectName);
  if (project === undefined) return yield* new RemovalProjectNotFoundError({ projectName });
  const removal = yield* planWithFreedFiles(
    stateOptions,
    state,
    yield* planRemoval(state, {
      cause: "project-removal",
      scope: { _tag: "project", projectName },
    }),
  );
  const application = profileApplicationFor(state, { _tag: "project", projectName });
  const home = yield* canonicalHome(homeDirectory);
  const hookEntriesKept = keptHookEntries(
    state.data.settingsEntries ?? [],
    ({ target }) => target._tag === "project-root" && target.projectName === projectName,
  ).map((kept) => {
    const sharedFile = sharedHookFileIssue(kept.adapter, kept.settingsPath, home);
    return sharedFile === "user-file" ? { ...kept, sharedFile } : kept;
  });
  return {
    kind: "project-removal-plan",
    version: 1,
    project: projectName,
    removal,
    picks: projectPicks(project),
    docsAttachments: projectDocsAttachments(project),
    profileLayers: (project.profileLayers ?? []).map((layer) => ({
      namespace: { _tag: "project" as const, projectName },
      ...layer,
    })),
    ...(application === undefined
      ? {}
      : {
          profileApplication: {
            namespace: application.namespace,
            profileName: application.profileName,
            sourceRegistrationId: application.sourceRegistrationId,
          },
        }),
    ...(hookEntriesKept.length === 0 ? {} : { hookEntriesKept }),
  } satisfies ProjectRemovalPlan;
});

const applyPlan = Effect.fnUntraced(function* (
  writer: StateCheckpointWriter,
  plan: ProjectRemovalPlan,
) {
  const removal = yield* applyRemovalWithWriter(writer, plan.removal);
  return {
    kind: "project-removal-application",
    version: 1,
    project: plan.project,
    removal,
  } satisfies typeof ProjectRemovalResultSchema.Type;
});

/**
 * Plans or applies the removal of one whole registered project: every link and docs mount Tack
 * made in its roots, then the project with its picks, docs settings, profile layers and fixed profile application,
 * then each bundle revision nothing refers to any more and the project's reader caches.
 * A link that cannot be removed safely keeps the project in removal until a later apply or
 * `state clean --pending` settles it. The worktrees are never touched.
 */
export const removeProject = Effect.fn("removal.removeProject")(function* (
  stateOptions: StateOptions,
  projectName: string,
  options: { readonly apply: boolean },
) {
  return yield* previewOrApply(stateOptions, {
    apply: options.apply,
    plan: ({ state }) => planFromState(stateOptions, state, projectName),
    applyPlan,
  });
});
