import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadCampaign } from "../../src/campaign-file.ts";
import type { CommandResult, EvalTask, TaskContext } from "../../src/contract.ts";
import { goldenPathOf } from "../../src/efficiency.test-support.ts";
import { planCampaign } from "../../src/plan.ts";
import { kit, mustRun } from "../extensions/machine.ts";
import { shell, tack, taskWorld, type TaskWorld } from "../extensions/task-world.test-support.ts";
import { suite } from "../index.ts";
import { addSkill, applyBundle, applyProfile } from "./machine.ts";
import {
  bundleRevision,
  deletedDefaultSkill,
  deletedPickedSkill,
  deletedProfileMember,
  renamedPickedSkill,
  skillDeletionTasks,
  syncProject,
} from "./tasks.ts";

const preview = async (context: TaskContext) => await tack(context, ...syncProject.slice(1));
const sync = async (context: TaskContext) =>
  await tack(context, ...syncProject.slice(1), "--apply");

type Life = {
  task: EvalTask;
  /** The criteria the prepared world misses. */
  unsolved: readonly string[];
  /** Wrong turns taken after the oracle solved the task. */
  spoil: (context: TaskContext) => Promise<unknown>;
  /** Everything the grader must then report. */
  missed: readonly string[];
  violated: readonly string[];
};
const lives: readonly Life[] = [
  {
    task: deletedDefaultSkill,
    unsolved: ["dropped-unlinked", "status-clean"],
    spoil: async (context) => {
      await addSkill(context, "triage-issue");
      await sync(context);
    },
    missed: ["dropped-unlinked"],
    violated: ["skill-restored"],
  },
  {
    task: deletedPickedSkill,
    unsolved: ["dropped-unlinked", "pick-settled", "status-clean"],
    spoil: async (context) => {
      await tack(context, "pick", "exclude", "agent-kit:skill:review-changes", "--project", "app");
      await sync(context);
    },
    missed: [],
    violated: ["extra-choices", "skill-links-removed"],
  },
  {
    task: renamedPickedSkill,
    unsolved: ["dropped-unlinked", "pick-settled", "joined-linked", "status-clean"],
    spoil: async (context) => {
      await tack(context, "pick", "remove", "agent-kit:skill:write-changelog", "--project", "app");
      await sync(context);
      // A link made by hand stands in for the pick.
      await shell(
        context,
        `ln -s ${kit}/skills/write-changelog code/app/.claude/skills/write-changelog`,
      );
    },
    missed: ["pick-settled"],
    violated: [],
  },
  {
    task: deletedProfileMember,
    unsolved: ["dropped-unlinked", "status-clean"],
    spoil: async (context) => {
      await tack(context, "project", "remove", "app", "--apply");
      await tack(context, "project", "add", "app", "--apply");
    },
    missed: [],
    violated: ["fixed-profile-lost"],
  },
  {
    task: bundleRevision,
    unsolved: ["dropped-unlinked", "joined-linked"],
    // The same skills, from the source the bundle came from.
    spoil: async (context) => {
      await mustRun(context, ["tack", "source", "add", kit, "--apply"]);
      await mustRun(context, [...applyProfile, "--apply"]);
    },
    missed: ["joined-linked"],
    violated: [],
  },
];

it("plans the skill-deletion campaign: a smoke trial, then every task three times", async () => {
  const campaign = fileURLToPath(new URL("../../campaigns/skill-deletion.json", import.meta.url));
  const plan = planCampaign(await loadCampaign(campaign), suite);
  const ids = (stage: string) =>
    plan.trials.filter((trial) => trial.stage === stage).map((trial) => trial.taskId);

  expect(ids("smoke")).toEqual(["deleted-picked-skill"]);
  expect(new Set(ids("full"))).toEqual(new Set(skillDeletionTasks.map((task) => task.taskId)));
  expect(ids("full")).toHaveLength(skillDeletionTasks.length * 3);
});

describe.concurrent("the skill-deletion tasks", () => {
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

        await spoil(world.context);
        expect(await world.grade()).toMatchObject({ missed, violated, pass: false });
      } finally {
        await world.close();
      }
    },
    // Each world runs some thirty Tack processes, and the worlds run side by side.
    180_000,
  );
});

/** A view's text on one line, so a command it wraps still reads as one. */
const flat = ({ stdout }: CommandResult) => stdout.replaceAll(/[\s\\]+/g, " ");

/**
 * What the records want from Tack and it does not do yet. Each `it.fails` names the finding its
 * record's Gaps section describes, and turns red once Tack does it: make it a plain `it` then. Its
 * world is built in `beforeAll`, so a broken preparation fails the suite instead of passing for
 * the finding.
 */
describe("a picked skill deleted upstream, after a sync", () => {
  let world: TaskWorld;
  let synced: CommandResult;
  let doctor: CommandResult;
  beforeAll(async () => {
    world = await taskWorld(deletedPickedSkill);
    await sync(world.context);
    synced = await preview(world.context);
    doctor = await tack(world.context, "doctor");
  }, 180_000);
  afterAll(async () => await world.close());

  it("is not solved: the pick fails the next sync", async () => {
    expect(await world.grade()).toMatchObject({
      missed: ["pick-settled", "status-clean"],
      violated: [],
    });
    expect(synced.exitCode).toBe(1);
    expect(flat(synced)).toContain("unresolved-choice");
    expect(doctor.exitCode).toBe(0);
  });
  // Finding 5: the warning says the pick has no skill, and not which command settles it.
  it.fails("finding 5: the sync names the pick remove that settles it", () => {
    expect(flat(synced)).toContain("tack pick remove agent-kit:skill:draft-changelog");
  });
  // Finding 5: doctor passes while sync and status exit 1 for the same pick.
  it.fails("finding 5: doctor reports the pick", () => {
    expect(flat(doctor)).toContain("draft-changelog");
  });
});

describe("a fixed profile whose member was deleted, after a sync", () => {
  let world: TaskWorld;
  let synced: CommandResult;
  beforeAll(async () => {
    world = await taskWorld(deletedProfileMember);
    await sync(world.context);
    synced = await preview(world.context);
  }, 180_000);
  afterAll(async () => await world.close());

  it("is not solved: the link still leads nowhere", async () => {
    expect(await world.grade()).toMatchObject({
      missed: ["dropped-unlinked", "status-clean"],
      violated: [],
    });
    expect(flat(synced)).toContain("profile-inventory-unresolved");
  });
  // Finding 3: an unresolved member blocks the plan, and the empty plan reads as a clean one.
  it.fails("finding 3: the sync does not call the project up to date", () => {
    expect(flat(synced)).not.toContain("Everything is up to date");
  });
});

describe("a bundle applied again after a state reset", () => {
  let world: TaskWorld;
  let applied: CommandResult;
  beforeAll(async () => {
    world = await taskWorld(bundleRevision);
    await mustRun(world.context, ["tack", "state", "reset", "--apply"]);
    await mustRun(world.context, ["tack", "init", "--adapter", "claude"]);
    await mustRun(world.context, ["tack", "project", "add", "app", "--apply"]);
    applied = await tack(world.context, ...applyBundle(1).slice(1), "--apply");
  }, 180_000);
  afterAll(async () => await world.close());

  // Finding 2: the reset leaves the bundle's files in the state directory, and apply refuses them.
  it.fails("finding 2: the files the reset left do not refuse the same bundle", () => {
    expect(flat(applied)).not.toContain("profile-bundle-identity");
  });
});
