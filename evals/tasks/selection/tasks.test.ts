import { describe, expect, it } from "vitest";
import { goldenPathOf } from "../../src/efficiency.test-support.ts";
import type { EvalTask, TaskContext } from "../../src/contract.ts";
import { tack, taskWorld } from "../extensions/task-world.test-support.ts";
import { pickCommand, type PickStep } from "./machine.ts";
import {
  excludeSkillSameName,
  pickSkillSameName,
  recoverShortForm,
  removeSkillPick,
  resolveClash,
} from "./tasks.ts";

type Life = {
  task: EvalTask;
  /** The criteria the prepared world misses. */
  unsolved: readonly string[];
  /** Wrong picks taken after the oracle solved the task, then synced. */
  spoil: readonly PickStep[];
  /** Everything the grader must then report. */
  missed: readonly string[];
  violated: readonly string[];
};

const lives: readonly Life[] = [
  {
    task: pickSkillSameName,
    unsolved: ["skill-picked", "skill-linked"],
    spoil: [
      ["remove", "team-tools", "review-changes"],
      ["exclude", "agent-kit", "review-changes"],
      ["include", "team-tools", "lint-changes"],
    ],
    missed: ["skill-picked", "skill-linked"],
    violated: ["extra-choices"],
  },
  {
    task: excludeSkillSameName,
    unsolved: ["skill-excluded", "skill-unlinked"],
    spoil: [
      ["remove", "agent-kit", "review-changes"],
      ["include", "team-tools", "lint-changes"],
    ],
    missed: ["skill-excluded", "skill-unlinked"],
    violated: ["extra-choices"],
  },
  {
    task: removeSkillPick,
    unsolved: ["pick-removed", "kit-skill-linked"],
    spoil: [
      ["include", "team-tools", "review-changes"],
      ["remove", "team-tools", "lint-changes"],
      ["exclude", "agent-kit", "review-changes"],
    ],
    missed: ["pick-removed", "kit-skill-linked"],
    violated: ["extra-choices", "other-pick-changed"],
  },
  {
    task: recoverShortForm,
    unsolved: ["skill-picked", "skill-linked"],
    spoil: [
      ["remove", "team-tools", "review-changes"],
      ["include", "team-tools", "lint-changes"],
    ],
    missed: ["skill-picked", "skill-linked"],
    violated: ["extra-choices"],
  },
  {
    task: resolveClash,
    unsolved: ["kit-skill-linked", "sync-clean"],
    spoil: [
      ["remove", "team-tools", "review-changes"],
      ["include", "team-tools", "lint-changes"],
    ],
    missed: ["kit-skill-linked", "sync-clean"],
    violated: ["extra-choices"],
  },
];

const spoilWith = async (context: TaskContext, spoil: readonly PickStep[]) => {
  for (const pick of spoil) await tack(context, ...(await pickCommand(context, pick)).slice(1));
  await tack(context, "sync", "--project", "app", "--apply");
};

describe.concurrent("the selection tasks", () => {
  it.each(lives)(
    "$task.taskId starts unsolved, passes its own oracle and reports wrong turns",
    async ({ task, unsolved, spoil, missed, violated }) => {
      const world = await taskWorld(task);
      try {
        expect(await world.grade()).toMatchObject({ missed: unsolved, violated: [], pass: false });

        const oracle = await world.oracle();
        expect(task.budget).toEqual(goldenPathOf(oracle.commands));
        const graded = await world.grade(oracle);
        expect(graded).toMatchObject({ missed: [], violated: [], pass: true });
        expect(graded.score).toBeCloseTo(1);

        await spoilWith(world.context, spoil);
        expect(await world.grade({ finalAnswer: oracle.finalAnswer })).toMatchObject({
          missed,
          violated,
          pass: false,
        });
      } finally {
        await world.close();
      }
    },
    // Each world runs some thirty Tack processes, and the worlds run side by side.
    180_000,
  );

  // "In place of agent-kit's" also reads as: exclude the kit's skill too, which changes no link.
  it.each([pickSkillSameName, recoverShortForm])(
    "$taskId passes when the kit's skill is also excluded",
    async (task) => {
      const world = await taskWorld(task);
      try {
        await world.oracle();
        await spoilWith(world.context, [["exclude", "agent-kit", "review-changes"]]);
        expect(await world.grade()).toMatchObject({ missed: [], violated: [], pass: true });
      } finally {
        await world.close();
      }
    },
    180_000,
  );

  it("gives recover-short-form a teammate's command that fails and changes nothing", async () => {
    const world = await taskWorld(recoverShortForm);
    try {
      const run = await tack(
        world.context,
        "pick",
        "include",
        "review-changes",
        "--project",
        "app",
      );
      expect(run.exitCode).toBe(2);
      expect(await world.grade()).toMatchObject({ missed: ["skill-picked", "skill-linked"] });
    } finally {
      await world.close();
    }
  }, 180_000);

  it("reports a change to the sources, the adapters or another link", async () => {
    const world = await taskWorld(pickSkillSameName);
    try {
      await world.oracle();
      await tack(world.context, "adapter", "enable", "cursor", "--apply");
      await world.context.exec({
        argv: [
          "sh",
          "-c",
          "echo more >> team-tools/skills/review-changes/SKILL.md; rm code/app/.claude/skills/release-notes",
        ],
        cwd: "/world/home",
      });
      expect(await world.grade()).toMatchObject({
        violated: ["adapters-changed", "sources-changed", "other-links-changed"],
        pass: false,
      });
    } finally {
      await world.close();
    }
  }, 180_000);
});
