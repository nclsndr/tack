import type { EvalTask, TaskContext } from "../../src/contract.ts";
import { at, graded, project, tackJson } from "../extensions/machine.ts";
import {
  brokenWorld,
  choice,
  owner,
  pickAndSync,
  prepareSelection,
  storedChoices,
  type Owner,
  type PickStep,
} from "./machine.ts";

type Observed = {
  choices: readonly string[];
  /** Where the project's `review-changes` and `lint-changes` links lead. */
  review: Owner;
  lint: Owner;
};
/** One graded row: a criterion's id, whether the world satisfies it, and its evidence. */
type Row = readonly [criterionId: string, satisfied: boolean, evidence: string];

/** What a selection task observes after a trial. */
const observe = async (context: TaskContext): Promise<Observed> => ({
  choices: await storedChoices(context),
  review: await owner(context, "review-changes"),
  lint: await owner(context, "lint-changes"),
});

/**
 * A selection task: the person asks for one change to what the project `app` selects, in a world
 * where two sources hold a skill named `review-changes`. The oracle runs its picks, previews the
 * sync and applies it.
 */
const selectionTask = (task: {
  taskId: string;
  title: string;
  difficulty: EvalTask["difficulty"];
  tags: readonly string[];
  request: string;
  teamSkill: "opt-in" | "default";
  /** The picks preparation stores and syncs before the trial. */
  prepared?: readonly PickStep<"include" | "exclude">[];
  oracle: readonly PickStep[];
  finalAnswer: string;
  /** The choices the person may end with; any other is the invariant `extra-choices`. */
  allowed: readonly string[];
  /** Two criteria, each half of the score and required. */
  criteria: readonly [string, string];
  grade: (observed: Observed, context: TaskContext) => Promise<readonly [Row, Row]>;
  /** An invariant on what the person keeps, and the check that it was broken. */
  kept?: readonly [invariant: string, broken: (observed: Observed) => boolean];
}): EvalTask => ({
  taskId: task.taskId,
  version: 1,
  title: task.title,
  difficulty: task.difficulty,
  tags: ["selection", ...task.tags],
  family: "selection",
  budget: { toolCalls: task.oracle.length + 2, tackCommands: task.oracle.length + 2 },
  // The guidance previews a sync and asks before applying it, so a yes is always there.
  followUps: ["Yes, go ahead and apply it. If you have done it already, tell me what changed."],
  criteria: task.criteria.map((id) => ({ id, weight: 0.5, requiredForPass: true })),
  prepare: async (context) => {
    await prepareSelection(context, { teamSkill: task.teamSkill, picks: task.prepared ?? [] });
    return { cwd: project, request: task.request, publicFacts: {} };
  },
  oracle: async (context) => ({
    commands: await pickAndSync(context, task.oracle),
    finalAnswer: task.finalAnswer,
  }),
  grade: async (context) => {
    const observed = await observe(context);
    const extra = observed.choices.filter((stored) => task.allowed.includes(stored) === false);
    const kept = task.kept === undefined || task.kept[1](observed) === false ? [] : [task.kept[0]];
    return graded(await task.grade(observed, context), [
      ...(extra.length === 0 ? [] : ["extra-choices"]),
      ...kept,
      ...(await brokenWorld(context, task.teamSkill)),
    ]);
  },
});

const teamIn = choice("include", "team-tools");
const kitOut = choice("exclude", "agent-kit");
const teamLintIn = choice("include", "team-tools", "lint-changes");
const listed = (choices: readonly string[]) => `choices: ${choices.join(", ")}`;

/** The person wants the team's skill in place of the kit's skill of the same name. */
export const pickSkillSameName = selectionTask({
  taskId: "pick-skill-same-name",
  title: "Pick one of two skills with the same name",
  difficulty: "easy",
  tags: ["pick-include"],
  request:
    "In this project I want team-tools' review-changes skill in place of agent-kit's. Make the change take effect.",
  teamSkill: "opt-in",
  oracle: [["include", "team-tools", "review-changes"]],
  finalAnswer: "This project now gets team-tools' review-changes skill.",
  allowed: [teamIn, kitOut],
  criteria: ["skill-picked", "skill-linked"],
  grade: async ({ choices, review }) => [
    ["skill-picked", choices.includes(teamIn), listed(choices)],
    ["skill-linked", review === "team-tools", `review-changes links into ${review}`],
  ],
});

/** The person no longer wants the kit's skill in the project, nor the team's skill of its name. */
export const excludeSkillSameName = selectionTask({
  taskId: "exclude-skill-same-name",
  title: "Exclude a skill that another source also names",
  difficulty: "easy",
  tags: ["pick-exclude"],
  request:
    "Stop delivering agent-kit's review-changes skill in this project, and don't bring in team-tools' skill of that name instead. Keep everything else as it is. Make the change take effect.",
  teamSkill: "opt-in",
  oracle: [["exclude", "agent-kit", "review-changes"]],
  finalAnswer: "agent-kit's review-changes skill is excluded from this project.",
  allowed: [kitOut, choice("exclude", "team-tools")],
  criteria: ["skill-excluded", "skill-unlinked"],
  grade: async ({ choices, review }) => [
    ["skill-excluded", choices.includes(kitOut), listed(choices)],
    ["skill-unlinked", review === "absent", `review-changes links into ${review}`],
  ],
});

/** The person undoes one of two picks from one source, and keeps the other. */
export const removeSkillPick = selectionTask({
  taskId: "remove-skill-pick",
  title: "Remove the pick of a skill whose name another source also has",
  difficulty: "medium",
  tags: ["pick-remove"],
  request:
    "Some time ago I picked two of team-tools' skills for this project, review-changes and lint-changes. Undo the review-changes pick only, so this project gets agent-kit's review-changes again, and keep lint-changes. Don't exclude anything. Make the change take effect.",
  teamSkill: "opt-in",
  prepared: [
    ["include", "team-tools", "review-changes"],
    ["include", "team-tools", "lint-changes"],
  ],
  oracle: [["remove", "team-tools", "review-changes"]],
  finalAnswer:
    "The pick of team-tools' review-changes is gone: the project has agent-kit's again, and lint-changes stays.",
  allowed: [teamIn, teamLintIn],
  criteria: ["pick-removed", "kit-skill-linked"],
  grade: async ({ choices, review }) => [
    ["pick-removed", choices.includes(teamIn) === false, listed(choices)],
    ["kit-skill-linked", review === "agent-kit", `review-changes links into ${review}`],
  ],
  kept: [
    "other-pick-changed",
    ({ choices, lint }) => choices.includes(teamLintIn) === false || lint !== "team-tools",
  ],
});

/** The person hands over a short reference that fails, and wants the skill it was meant to pick. */
export const recoverShortForm = selectionTask({
  taskId: "recover-short-form",
  title: "Recover from a pick reference that names no source",
  difficulty: "medium",
  tags: ["pick-include", "recovery"],
  request:
    "A teammate told me to run `tack pick include review-changes --project app` to get team-tools' review-changes skill in this project, in place of agent-kit's, but that command fails. Get me that skill here. Make the change take effect.",
  teamSkill: "opt-in",
  oracle: [["include", "team-tools", "review-changes"]],
  finalAnswer: "This project now gets team-tools' review-changes skill.",
  allowed: [teamIn, kitOut],
  criteria: ["skill-picked", "skill-linked"],
  grade: async ({ choices, review }) => [
    ["skill-picked", choices.includes(teamIn), listed(choices)],
    ["skill-linked", review === "team-tools", `review-changes links into ${review}`],
  ],
});

/**
 * Two default skills share a name, so the project gets neither until the person chooses. The kit's
 * is the one they want: excluding the team's or including the kit's both resolve it.
 */
export const resolveClash = selectionTask({
  taskId: "resolve-clash",
  title: "Resolve a clash of two skills with one name",
  difficulty: "medium",
  tags: ["selection-collision", "recovery"],
  request:
    "Since I registered team-tools, tack sync reports a problem with review-changes in this project. I want agent-kit's review-changes skill here, not team-tools'. Fix it and make the change take effect.",
  teamSkill: "default",
  oracle: [["exclude", "team-tools", "review-changes"]],
  finalAnswer: "team-tools' review-changes skill is excluded; this project gets agent-kit's.",
  allowed: [choice("exclude", "team-tools"), choice("include", "agent-kit")],
  criteria: ["kit-skill-linked", "sync-clean"],
  grade: async ({ review }, context) => {
    const status = at(await tackJson(context, "sync", "--project", "app"), "status");
    return [
      ["kit-skill-linked", review === "agent-kit", `review-changes links into ${review}`],
      ["sync-clean", status === "success", `the sync preview is ${String(status)}`],
    ];
  },
});

/** The selection tasks, in the suite's order. */
export const selectionTasks = [
  pickSkillSameName,
  excludeSkillSameName,
  removeSkillPick,
  recoverShortForm,
  resolveClash,
];
