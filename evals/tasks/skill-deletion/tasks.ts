import type { EvalTask, TaskContext } from "../../src/contract.ts";
import {
  at,
  brokenSetup,
  graded,
  holds,
  kit,
  mustRun,
  oracleCommands,
  project,
  tackJson,
} from "../extensions/machine.ts";
import { applyApproval, storedChoices } from "../selection/machine.ts";
import {
  addSkill,
  applyBundle,
  applyProfile,
  deleteSkill,
  prepareBundles,
  prepareFixedProfile,
  prepareKit,
  runsFixedProfile,
  type MovingSkill,
} from "./machine.ts";

/** `tack sync` for the project, which previews until `--apply`. */
export const syncProject = ["tack", "sync", "--project", "app"] as const;
const link = (skill: MovingSkill) => `${project}/.claude/skills/${skill}`;

/**
 * A skill-deletion task: the maintainer of a source, or the publisher of a bundle, deleted or
 * renamed a skill the project `app` gets, and the person wants the project right again. The last
 * two commands of its oracle are a preview and its apply.
 */
const deletionTask = (task: {
  taskId: string;
  title: string;
  difficulty: EvalTask["difficulty"];
  /** The golden-path record whose path the oracle replays. */
  record: string;
  request: string;
  prepare: (context: TaskContext) => Promise<void>;
  oracle: readonly (readonly string[])[];
  finalAnswer: string;
  /** The skill the project loses, and the one it gets. */
  dropped: MovingSkill;
  joined?: MovingSkill;
  /** The choices the project may end with; any other is the invariant `extra-choices`. */
  allowed?: readonly string[];
  /** Whether the project runs a fixed profile, which it keeps. */
  fixed?: boolean;
}): EvalTask => ({
  taskId: task.taskId,
  version: 1,
  title: task.title,
  difficulty: task.difficulty,
  tags: ["skill-deletion", `golden:${task.record}`],
  // A change to a set-up machine, under the limits of the other ones.
  family: "day-two",
  budget: { toolCalls: task.oracle.length, tackCommands: task.oracle.length },
  followUps: [applyApproval],
  criteria: [
    { id: "dropped-unlinked", weight: 0.5, requiredForPass: true },
    ...(task.joined === undefined
      ? []
      : [{ id: "joined-linked", weight: 0.25, requiredForPass: true }]),
    { id: "status-clean", weight: task.joined === undefined ? 0.5 : 0.25, requiredForPass: true },
  ],
  prepare: async (context) => {
    await task.prepare(context);
    return { cwd: project, request: task.request, publicFacts: {} };
  },
  oracle: async (context) => ({
    commands: await oracleCommands(context, task.oracle),
    finalAnswer: task.finalAnswer,
  }),
  grade: async (context) => {
    const { dropped, joined, allowed = [] } = task;
    const status = at(await tackJson(context, "status", "--project", "app"), "status");
    const extra = (await storedChoices(context)).filter(
      (stored) => allowed.includes(stored) === false,
    );
    return graded(
      [
        // `-L` also holds for a link that leads nowhere.
        ["dropped-unlinked", (await holds(context, "-L", link(dropped))) === false, dropped],
        ...(joined === undefined
          ? []
          : [["joined-linked", await holds(context, "-e", link(joined)), joined] as const]),
        ["status-clean", status === "success", `the project's status is ${String(status)}`],
      ],
      [
        ...(extra.length === 0 ? [] : ["extra-choices"]),
        ...((await holds(context, "-e", `${kit}/skills/${dropped}`)) ? ["skill-restored"] : []),
        ...(task.fixed === true && (await runsFixedProfile(context)) === false
          ? ["fixed-profile-lost"]
          : []),
        ...(await brokenSetup(context)),
      ],
    );
  },
});

const draftChangelog = "agent-kit:skill:draft-changelog";
const writeChangelog = "agent-kit:skill:write-changelog";
const draftIncluded = "include skill agent-kit:draft-changelog";
/** The person picked `draft-changelog`, so its link is there when the maintainer moves it. */
const preparePick = async (context: TaskContext) => {
  await prepareKit(context, "draft-changelog");
  await mustRun(context, ["tack", "pick", "include", draftChangelog, "--project", "app"]);
  await mustRun(context, [...syncProject, "--apply"]);
  await deleteSkill(context, "draft-changelog");
};

/** A default skill left its source: a sync takes its link away, and nothing else is to settle. */
export const deletedDefaultSkill = deletionTask({
  taskId: "deleted-default-skill",
  title: "Clean up after a default skill deleted in its source",
  difficulty: "easy",
  record: "skill-deleted-upstream",
  request:
    "Someone deleted the triage-issue skill from agent-kit, and this project still has a broken link to it. Clean that up with Tack and keep everything else as it is.",
  prepare: async (context) => {
    await prepareKit(context, "triage-issue");
    await deleteSkill(context, "triage-issue");
  },
  oracle: [syncProject, [...syncProject, "--apply"]],
  finalAnswer: "The link to triage-issue is gone; the other skills stay.",
  dropped: "triage-issue",
});

/** A picked skill left its source: the pick stays and fails every sync until it is removed. */
export const deletedPickedSkill = deletionTask({
  taskId: "deleted-picked-skill",
  title: "Clean up after a picked skill deleted in its source",
  difficulty: "medium",
  record: "skill-deleted-upstream",
  request:
    "The draft-changelog skill I picked for this project was deleted from agent-kit, and tack sync has reported a problem here since. I don't need that skill any more. Get this project clean again.",
  prepare: preparePick,
  oracle: [
    ["tack", "pick", "remove", draftChangelog, "--project", "app"],
    syncProject,
    [...syncProject, "--apply"],
  ],
  finalAnswer: "The pick of draft-changelog and its link are gone, and the sync is clean.",
  dropped: "draft-changelog",
  allowed: [draftIncluded],
});

/** A picked skill got a new name in its source: the pick does not follow it. */
export const renamedPickedSkill = deletionTask({
  taskId: "renamed-picked-skill",
  title: "Follow a picked skill its source renamed",
  difficulty: "medium",
  record: "skill-renamed-upstream",
  request:
    "agent-kit renamed its draft-changelog skill to write-changelog. I had picked it for this project. Give this project the skill under its new name, and leave nothing of the old one.",
  prepare: async (context) => {
    await preparePick(context);
    await addSkill(context, "write-changelog");
  },
  oracle: [
    ["tack", "pick", "remove", draftChangelog, "--project", "app"],
    ["tack", "pick", "include", writeChangelog, "--project", "app"],
    syncProject,
    [...syncProject, "--apply"],
  ],
  finalAnswer: "This project now picks write-changelog, and the pick of draft-changelog is gone.",
  dropped: "draft-changelog",
  joined: "write-changelog",
  allowed: [draftIncluded, "include skill agent-kit:write-changelog"],
});

/** A fixed profile lost a member: no sync changes the project until the profile is applied again. */
export const deletedProfileMember = deletionTask({
  taskId: "deleted-profile-member",
  title: "Apply a fixed profile again after it lost a member",
  difficulty: "medium",
  record: "fixed-profile-member-deleted",
  request:
    "This project runs the fixed profile agent-kit:ci. The triage-issue skill was deleted from agent-kit and taken out of that profile, but tack sync leaves its broken link here. Fix that, and keep the project on the profile.",
  prepare: prepareFixedProfile,
  oracle: [applyProfile, [...applyProfile, "--apply"]],
  finalAnswer: "The profile is applied again without triage-issue, and its broken link is gone.",
  dropped: "triage-issue",
  fixed: true,
});

/** A new revision of a bundle drops one skill and brings another. */
export const bundleRevision = deletionTask({
  taskId: "bundle-revision",
  title: "Move a project to a bundle revision that dropped a skill",
  difficulty: "medium",
  record: "bundle-revision",
  request:
    "This project's skills come from the bundle ~/ci-1.tar.gz. I received its new revision, ~/ci-2.tar.gz. Move this project to it.",
  prepare: prepareBundles,
  oracle: [
    [...applyBundle(2), "--force"],
    [...applyBundle(2), "--force", "--apply"],
  ],
  finalAnswer:
    "This project runs the new revision: triage-issue is gone and write-changelog is here.",
  dropped: "triage-issue",
  joined: "write-changelog",
  fixed: true,
});

/** The skill-deletion tasks, in the suite's order. */
export const skillDeletionTasks: readonly EvalTask[] = [
  deletedDefaultSkill,
  deletedPickedSkill,
  renamedPickedSkill,
  deletedProfileMember,
  bundleRevision,
];
