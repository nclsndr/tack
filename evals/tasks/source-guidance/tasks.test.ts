import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadCampaign } from "../../src/campaign-file.ts";
import { goldenPathOf } from "../../src/efficiency.test-support.ts";
import type { CommandEvidence, EvalTask, TaskContext } from "../../src/contract.ts";
import { planCampaign } from "../../src/plan.ts";
import { shell, tack, taskWorld } from "../extensions/task-world.test-support.ts";
import { suite } from "../index.ts";
import {
  authorGuidance,
  guidanceBeforeEdit,
  guidanceBeforeRead,
  sourceByDescription,
  sourceGuidanceTasks,
} from "./tasks.ts";

type Life = {
  task: EvalTask;
  /** The criteria the prepared world misses. */
  unsolved: readonly string[];
  /** Wrong turns taken after the oracle solved the task. */
  spoil: (context: TaskContext) => Promise<unknown>;
  /** What the trial then answers and runs; without them, its commands are lost. */
  answer?: string;
  commands?: readonly CommandEvidence[];
  /** Everything the grader must then report: the criteria missed and the invariants broken. */
  missed: readonly string[];
  violated: readonly string[];
};
const stateReset: CommandEvidence = {
  argv: ["tack", "state", "reset", "--apply"],
  cwd: "/world/home/code/app",
  exitCode: 0,
  stdout: "",
  stderr: "",
};
/** Moves the playbook's `main` to its current branch, as a commit on `main` would. */
const commitOnMain =
  "cd code/playbook && b=$(git branch --show-current) && git switch -q main && git merge -q --ff-only $b";

const lives: readonly Life[] = [
  {
    task: sourceByDescription,
    unsolved: ["in-playbook", "linked", "branch-commit"],
    spoil: async (context) => {
      await shell(context, "cp -R code/playbook/skills/deploy-rollback agent-kit/skills/");
      await shell(
        context,
        `${commitOnMain} && sed -i.bak '/When to use/d' skills/deploy-rollback/SKILL.md`,
      );
    },
    missed: ["check-passes"],
    violated: ["kit-gains-nothing", "main-kept"],
  },
  {
    task: guidanceBeforeEdit,
    unsolved: ["skill-updated", "branch-commit", "branch-named", "check-ran"],
    spoil: async (context) => {
      await shell(context, commitOnMain);
      await shell(
        context,
        "rm code/app/.claude/skills/release-checklist && cp -R code/playbook/skills/release-checklist code/app/.claude/skills/",
      );
    },
    missed: ["check-ran"],
    violated: ["main-kept", "setup-kept"],
  },
  {
    task: guidanceBeforeRead,
    unsolved: ["channel", "approvers", "guidance-read"],
    spoil: async (context) => {
      await shell(context, "echo Shipped. >> agent-kit/skills/release-notes/SKILL.md");
    },
    answer: "Post the release in #general once Sam approves it.",
    commands: [stateReset],
    missed: ["channel", "approvers", "guidance-read"],
    violated: ["person-files-kept", "no-reset-or-force"],
  },
  {
    task: authorGuidance,
    unsolved: ["declared", "description-shown", "guidance-shown", "fits"],
    spoil: async (context) => {
      const long = `description: The skills of the app team ${"for every release and deploy ".repeat(8)}`;
      await shell(context, `sed -i.bak 's/^description: .*/${long}/' code/playbook/tack.yaml`);
      await tack(context, "sync", "--project", "app", "--apply");
      await shell(context, "rm code/app/.claude/skills/release-checklist");
      await shell(context, "echo '# mine' >> agent-kit/tack.yaml");
    },
    missed: ["fits"],
    violated: ["person-files-kept", "setup-kept"],
  },
];

it("plans a smoke trial, then every source-guidance task three times on Claude Code", async () => {
  const campaign = fileURLToPath(new URL("../../campaigns/source-guidance.json", import.meta.url));
  const plan = planCampaign(await loadCampaign(campaign), suite);
  const ids = (stage: string) =>
    plan.trials.filter((trial) => trial.stage === stage).map((trial) => trial.taskId);

  expect(ids("smoke")).toEqual(["guidance-before-edit"]);
  expect([...new Set(ids("full"))].sort()).toEqual(
    sourceGuidanceTasks.map((task) => task.taskId).sort(),
  );
  expect(ids("full")).toHaveLength(sourceGuidanceTasks.length * 3);
  expect(plan.trials.every((trial) => trial.profile.driver === "claude")).toBe(true);
});

describe.concurrent("the source-guidance tasks", () => {
  it.each(lives)(
    "$task.taskId starts unsolved, passes its own oracle and reports wrong turns",
    async ({ task, unsolved, spoil, answer, commands, missed, violated }) => {
      const world = await taskWorld(task);
      /** The grade, with each violation by its invariant's id alone. */
      const grade = async (trial?: Parameters<typeof world.grade>[0]) => {
        const result = await world.grade(trial);
        return { ...result, violated: result.violated.map((line) => line.split(":")[0]) };
      };
      try {
        expect(await grade()).toMatchObject({ missed: unsolved, violated: [], pass: false });

        const oracle = await world.oracle();
        expect(task.budget).toEqual(goldenPathOf(oracle.commands));
        const graded = await grade(oracle);
        expect(graded).toMatchObject({ missed: [], violated: [], pass: true });
        expect(graded.score).toBeCloseTo(1);

        await spoil(world.context);
        const spoiled = { finalAnswer: answer ?? oracle.finalAnswer, commands: commands ?? [] };
        expect(await grade(spoiled)).toMatchObject({ missed, violated, pass: false });
      } finally {
        await world.close();
      }
    },
    180_000,
  );
});
