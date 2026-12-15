import type { TaskSuite } from "../src/contract.ts";
import { dayTwoTasks } from "./day-two/tasks.ts";
import { reportVersion } from "./example/report-version.ts";
import { docsAttach, docsPage } from "./extensions/docs.ts";
import { docsReviewApply, docsReviewAsk } from "./extensions/docs-review.ts";
import { scriptAuthor, scriptHistory } from "./extensions/scripts.ts";
import { extensionNeeded, extensionOff } from "./extensions/switch.ts";
import { guidedScenarios } from "./onboarding/guided.ts";
import { workerWorktree } from "./onboarding/worker.ts";
import { onboardingWorld } from "./onboarding/world.ts";
import { selectionTasks } from "./selection/tasks.ts";
import { skillDeletionTasks } from "./skill-deletion/tasks.ts";
import { sourceGuidanceTasks } from "./source-guidance/tasks.ts";

/**
 * The checkout's own suite, which the runner loads when no `--suite` is named: a neutral example
 * task that exercises the eval runner, the tasks of the extension system, the selection tasks, the
 * source-guidance tasks, the day-two tasks, the skill-deletion tasks and the onboarding scenarios.
 */
export const suite: TaskSuite = {
  contractVersion: 1,
  families: [
    {
      id: "example",
      limits: {
        wallSeconds: 180,
        toolCalls: 10,
        outputBytes: 1048576,
        maxTurns: 10,
        budgetUsd: 0.25,
      },
    },
    {
      // Operate what is there: a switch, an attachment, a run or its history.
      id: "extension-use",
      limits: {
        wallSeconds: 420,
        toolCalls: 25,
        outputBytes: 2097152,
        maxTurns: 30,
        budgetUsd: 0.5,
      },
    },
    {
      // Write a page or a script, check it and act on what comes back.
      id: "extension-authoring",
      limits: {
        wallSeconds: 900,
        toolCalls: 40,
        outputBytes: 4194304,
        maxTurns: 50,
        budgetUsd: 1,
      },
    },
    {
      // One change to what a project selects: a pick or two, a sync preview and its apply.
      id: "selection",
      limits: {
        wallSeconds: 420,
        toolCalls: 25,
        outputBytes: 2097152,
        maxTurns: 30,
        budgetUsd: 0.5,
      },
    },
    {
      // Read, follow or write what a source says about itself, on a machine Tack already serves.
      id: "source-guidance",
      limits: {
        wallSeconds: 600,
        toolCalls: 30,
        outputBytes: 4194304,
        maxTurns: 40,
        budgetUsd: 0.75,
      },
    },
    {
      // Change a set-up machine: follow a moved source or a deleted skill, add an agent harness or
      // a clone, answer from it.
      id: "day-two",
      limits: {
        wallSeconds: 420,
        toolCalls: 25,
        outputBytes: 2097152,
        maxTurns: 30,
        budgetUsd: 0.5,
      },
    },
    {
      // A whole onboarding is several user turns and tens of commands, an npm install included.
      id: "onboarding",
      limits: {
        wallSeconds: 900,
        toolCalls: 80,
        outputBytes: 16777216,
        maxTurns: 200,
        budgetUsd: 8,
      },
    },
  ],
  tasks: [
    reportVersion,
    extensionNeeded,
    extensionOff,
    docsAttach,
    docsPage,
    docsReviewApply,
    docsReviewAsk,
    scriptAuthor,
    scriptHistory,
    ...selectionTasks,
    ...sourceGuidanceTasks,
    ...dayTwoTasks,
    ...skillDeletionTasks,
    ...guidedScenarios,
    workerWorktree,
  ],
  files: [onboardingWorld.file],
};
