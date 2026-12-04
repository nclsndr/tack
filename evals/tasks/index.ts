import type { TaskSuite } from "../src/contract.ts";
import { reportVersion } from "./example/report-version.ts";
import { docsAttach, docsPage } from "./extensions/docs.ts";
import { docsReviewApply, docsReviewAsk } from "./extensions/docs-review.ts";
import { scriptAuthor, scriptHistory } from "./extensions/scripts.ts";
import { extensionNeeded, extensionOff } from "./extensions/switch.ts";
import { onboardingWorld } from "./onboarding/world.ts";

/**
 * The checkout's own suite, which the runner loads when no `--suite` is named: a neutral example
 * task that exercises the harness, and the tasks of the extension system.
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
  ],
  files: [onboardingWorld.file],
};
