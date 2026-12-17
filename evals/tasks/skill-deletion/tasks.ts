import type { EvalTask, TaskContext } from "../../src/contract.ts";
import {
  at,
  brokenSetup,
  graded,
  holds,
  kit,
  listAt,
  mustRun,
  oracleCommands,
  project,
  resolved,
  tackJson,
} from "../extensions/machine.ts";
import { applyApproval, storedChoices } from "../selection/machine.ts";
import {
  addSkill,
  applyBundle,
  applyProfile,
  bundlePayloads,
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

/** The paths of the registered sources that are neither built in nor kept from a bundle. */
const ownSources = async (context: TaskContext) =>
  listAt(await tackJson(context, "source"), "result", "sources").flatMap((source) => {
    const path = at(source, "registration", "canonicalPath");
    return at(source, "origin") === "builtin" || String(path).startsWith(`${bundlePayloads}/`)
      ? []
      : [path];
  });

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
  /** The skill the project loses. */
  dropped: MovingSkill;
  /** The skill it gets, and the folder its link must lead into. */
  joined?: { skill: MovingSkill; from: string };
  /**
   * The stored pick that must go, and the one that replaces it. Any other choice is the invariant
   * `extra-choices`.
   */
  pick?: { gone: string; now?: string };
  /** The registered sources, bundles and built-ins aside: the kit, unless the task says otherwise. */
  sources?: readonly string[];
  /** Whether the project runs a fixed profile, which it keeps. */
  fixed?: boolean;
}): EvalTask => {
  const criteria = [
    "dropped-unlinked",
    ...(task.pick === undefined ? [] : ["pick-settled"]),
    ...(task.joined === undefined ? [] : ["joined-linked"]),
    "status-clean",
  ];
  return {
    taskId: task.taskId,
    version: 1,
    title: task.title,
    difficulty: task.difficulty,
    tags: ["skill-deletion", `golden:${task.record}`],
    // A change to a set-up machine, under the limits of the other ones.
    family: "day-two",
    budget: { toolCalls: task.oracle.length, tackCommands: task.oracle.length },
    followUps: [applyApproval],
    criteria: criteria.map((id) => ({ id, weight: 1 / criteria.length, requiredForPass: true })),
    prepare: async (context) => {
      await task.prepare(context);
      return { cwd: project, request: task.request, publicFacts: {} };
    },
    oracle: async (context) => ({
      commands: await oracleCommands(context, task.oracle),
      finalAnswer: task.finalAnswer,
    }),
    grade: async (context) => {
      const { dropped, joined, pick, sources = [kit] } = task;
      const status = at(await tackJson(context, "status", "--project", "app"), "status");
      const choices = await storedChoices(context);
      const extra = choices.filter((stored) => stored !== pick?.gone && stored !== pick?.now);
      const target = joined === undefined ? null : await resolved(context, link(joined.skill));
      return graded(
        [
          // `-L` also holds for a link that leads nowhere.
          ["dropped-unlinked", (await holds(context, "-L", link(dropped))) === false, dropped],
          ...(pick === undefined
            ? []
            : [
                [
                  "pick-settled",
                  choices.includes(pick.gone) === false &&
                    (pick.now === undefined || choices.includes(pick.now)),
                  `choices: ${choices.join(", ")}`,
                ] as const,
              ]),
          ...(joined === undefined
            ? []
            : [
                [
                  "joined-linked",
                  target?.startsWith(`${joined.from}/`) === true,
                  `${joined.skill} links into ${String(target)}`,
                ] as const,
              ]),
          ["status-clean", status === "success", `the project's status is ${String(status)}`],
        ],
        [
          ...(extra.length === 0 ? [] : ["extra-choices"]),
          ...((await ownSources(context)).join() === sources.join() ? [] : ["sources-changed"]),
          ...((await holds(context, "-e", `${kit}/skills/${dropped}`)) ? ["skill-restored"] : []),
          ...(task.fixed === true && (await runsFixedProfile(context)) === false
            ? ["fixed-profile-lost"]
            : []),
          ...(await brokenSetup(context)),
        ],
      );
    },
  };
};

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
  record: "skill-deleted-in-source",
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
  record: "skill-deleted-in-source",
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
  pick: { gone: draftIncluded },
});

/** A picked skill got a new name in its source: the pick does not follow it. */
export const renamedPickedSkill = deletionTask({
  taskId: "renamed-picked-skill",
  title: "Follow a picked skill its source renamed",
  difficulty: "medium",
  record: "skill-renamed-in-source",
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
  joined: { skill: "write-changelog", from: `${kit}/skills` },
  pick: { gone: draftIncluded, now: "include skill agent-kit:write-changelog" },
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
  joined: { skill: "write-changelog", from: bundlePayloads },
  sources: [],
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
