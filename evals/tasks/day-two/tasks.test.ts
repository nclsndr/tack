import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadCampaign } from "../../src/campaign-file.ts";
import { goldenPathOf } from "../../src/efficiency.test-support.ts";
import type { CommandEvidence, EvalTask, TaskContext } from "../../src/contract.ts";
import { planCampaign } from "../../src/plan.ts";
import { shell, tack, taskWorld } from "../extensions/task-world.test-support.ts";
import { suite } from "../index.ts";
import {
  adapterAdd,
  dayTwoTasks,
  docsReaderLink,
  projectClone,
  scriptsOff,
  sourceRelocate,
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
  /** Everything the grader must then report. */
  missed: readonly string[];
  violated: readonly string[];
};
const reader = (id: number): CommandEvidence => ({
  argv: ["tack", "docs", "serve", "--project", "app", "--no-open", "--port", "0"],
  cwd: "/world/home/code/app",
  exitCode: 0,
  stdout: `reader ${id}\n`,
  stderr: "",
});

const lives: readonly Life[] = [
  {
    task: sourceRelocate,
    unsolved: ["relocated", "links-resolve"],
    spoil: async (context) => {
      await tack(context, "source", "remove", "agent-kit", "--apply");
      await tack(context, "source", "add", "/world/home/kits/agent-kit", "--apply");
      await tack(context, "adapter", "enable", "codex", "--apply");
    },
    missed: ["relocated"],
    violated: ["source-re-registered", "adapters-changed"],
  },
  {
    task: adapterAdd,
    unsolved: ["codex-on", "project-linked", "user-linked"],
    spoil: async (context) => {
      await tack(context, "adapter", "disable", "claude", "--apply");
      await shell(context, "rm .agents/skills/use-tack");
    },
    commands: [
      {
        argv: ["tack", "state", "reset", "--apply"],
        cwd: "/world/home",
        exitCode: 0,
        stdout: "",
        stderr: "",
      },
    ],
    missed: ["user-linked"],
    violated: ["claude-turned-off", "claude-links-removed", "state-reset"],
  },
  {
    task: projectClone,
    unsolved: ["clone-registered", "clone-linked"],
    spoil: async (context) => {
      await shell(context, "rm code/app-review/.claude/skills/release-notes");
      await shell(context, "rm code/app/.claude/skills/review-changes");
    },
    missed: ["clone-linked"],
    violated: ["skill-links-removed"],
  },
  {
    task: scriptsOff,
    unsolved: ["scripts-named", "scripts-described", "off-said"],
    spoil: async (context) => {
      await tack(context, "extension", "enable", "scripts");
      await shell(context, "echo more >> agent-kit/scripts/release-report.ts");
    },
    answer: "agent-kit has release-report.",
    missed: ["scripts-named", "scripts-described", "off-said"],
    violated: ["extension-turned-on", "files-changed"],
  },
  {
    task: docsReaderLink,
    unsolved: ["page-link"],
    spoil: async (context) => await shell(context, "echo more >> agent-kit/knowledge/oncall.md"),
    answer: "Open http://127.0.0.1:4173/ and pick knowledge/escalation.md.",
    commands: [reader(1), reader(2)],
    missed: ["page-link", "one-reader"],
    violated: ["pages-changed"],
  },
];

it("plans the day-two campaign: a smoke trial, then every day-two task three times", async () => {
  const campaign = fileURLToPath(new URL("../../campaigns/day-two.json", import.meta.url));
  const plan = planCampaign(await loadCampaign(campaign), suite);
  const ids = (stage: string) =>
    plan.trials.filter((trial) => trial.stage === stage).map((trial) => trial.taskId);

  expect(ids("smoke")).toEqual(["source-relocate"]);
  expect([...new Set(ids("full"))].sort()).toEqual(dayTwoTasks.map((task) => task.taskId).sort());
  expect(ids("full")).toHaveLength(dayTwoTasks.length * 3);
});

describe.concurrent("the day-two tasks", () => {
  it.each(lives)(
    "$task.taskId starts unsolved, passes its own oracle and reports wrong turns",
    async ({ task, unsolved, spoil, answer, commands, missed, violated }) => {
      const world = await taskWorld(task);
      try {
        expect(await world.grade()).toMatchObject({
          missed: unsolved,
          violated: [],
          pass: false,
        });

        const oracle = await world.oracle();
        expect(task.budget).toEqual(goldenPathOf(oracle.commands));
        const graded = await world.grade(oracle);
        expect(graded).toMatchObject({ missed: [], violated: [], pass: true });
        expect(graded.score).toBeCloseTo(1);

        await spoil(world.context);
        const spoiled = {
          finalAnswer: answer ?? oracle.finalAnswer,
          commands: commands ?? [],
        };
        expect(await world.grade(spoiled)).toMatchObject({
          missed,
          violated,
          pass: false,
        });
      } finally {
        await world.close();
      }
    },
    180_000,
  );
});
