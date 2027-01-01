import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { loadCampaign } from "../../src/campaign-file.ts";
import { goldenPathOf } from "../../src/efficiency.test-support.ts";
import type { CommandEvidence, CommandResult, EvalTask, TaskContext } from "../../src/contract.ts";
import { planCampaign, scoreGrade } from "../../src/plan.ts";
import { suite } from "../index.ts";
import { localContext } from "../task-context.test-support.ts";

/**
 * One task prepared in a fresh local world, on the machine the task names, and what its grader
 * says about it at any moment.
 */
export async function taskWorld(task: EvalTask) {
  const { context, close } = await localContext(
    task.machine === undefined ? {} : { machine: task.machine },
  );
  const prepared = await task.prepare(context);
  /** The criteria a trial that ends here would miss, the invariants it would violate, and its result. */
  const grade = async (
    trial: { commands?: readonly CommandEvidence[]; finalAnswer?: string } = {},
  ) => {
    const result = await task.grade({
      ...context,
      prepared,
      commands: trial.commands ?? [],
      finalAnswer: trial.finalAnswer ?? "",
      outcome: "completed",
    });
    const missed = result.criteria.flatMap(({ criterionId, satisfied }) =>
      satisfied === true ? [] : [criterionId],
    );
    const { pass, score } = scoreGrade(task, result, "completed");
    return { missed, violated: result.violatedInvariants, pass, score };
  };
  return { context, prepared, grade, oracle: () => task.oracle(context, prepared), close };
}
export type TaskWorld = Awaited<ReturnType<typeof taskWorld>>;

/** Runs a shell command in the world, as an agent's wrong turn. */
export const shell = async (context: TaskContext, script: string) =>
  await context.exec({ argv: ["sh", "-c", script], cwd: "/world/home" });
/** Runs Tack in the project, as an agent's wrong turn. */
export const tack = async (context: TaskContext, ...args: readonly string[]) =>
  await context.exec({ argv: ["tack", ...args], cwd: "/world/home/code/app" });
/** A view's text on one line, so a command it wraps still reads as one. */
export const flat = ({ stdout }: Pick<CommandResult, "stdout">) =>
  stdout.replaceAll(/[\s\\]+/g, " ");

/** What a task's grader says as the task is prepared, solved by its oracle and then spoiled. */
export type Life = {
  readonly task: EvalTask;
  /** The criteria the prepared world misses. */
  readonly unsolved: readonly string[];
  /** Wrong turns taken after the oracle solved the task. */
  readonly spoil: (context: TaskContext) => Promise<unknown>;
  /** What the trial then answers and runs; without them, it answers as the oracle and runs nothing. */
  readonly answer?: string;
  readonly commands?: readonly CommandEvidence[];
  /** Everything the grader must then report: the criteria missed and the violations, each in full. */
  readonly missed: readonly string[];
  readonly violated: readonly string[];
};

/** Tests that each task starts unsolved, passes its own oracle within its budget and reports wrong turns. */
export const testLives = (lives: readonly Life[]) =>
  it.each(lives)(
    "$task.taskId starts unsolved, passes its own oracle and reports wrong turns",
    async ({ task, unsolved, spoil, answer, commands = [], missed, violated }) => {
      const world = await taskWorld(task);
      try {
        expect(await world.grade()).toMatchObject({ missed: unsolved, violated: [], pass: false });

        const oracle = await world.oracle();
        expect(task.budget).toEqual(goldenPathOf(oracle.commands));
        const graded = await world.grade(oracle);
        expect(graded).toMatchObject({ missed: [], violated: [], pass: true });
        expect(graded.score).toBeCloseTo(1);

        await spoil(world.context);
        const spoiled = { finalAnswer: answer ?? oracle.finalAnswer, commands };
        expect(await world.grade(spoiled)).toMatchObject({ missed, violated, pass: false });
      } finally {
        await world.close();
      }
    },
    // Each world runs thirty to forty Tack processes, and the worlds run side by side.
    180_000,
  );

/** Expects a campaign to plan one smoke trial, then every task of `tasks` three times on Claude Code. */
export async function expectCampaign(name: string, smoke: string, tasks: readonly EvalTask[]) {
  const file = fileURLToPath(new URL(`../../campaigns/${name}.json`, import.meta.url));
  const { trials } = planCampaign(await loadCampaign(file), suite);
  const ids = (stage: string) =>
    trials.filter((trial) => trial.stage === stage).map((trial) => trial.taskId);
  expect(ids("smoke")).toEqual([smoke]);
  expect(ids("full").toSorted()).toEqual(
    tasks.flatMap(({ taskId }) => [taskId, taskId, taskId]).toSorted(),
  );
  expect(trials.every((trial) => trial.profile.driver === "claude")).toBe(true);
}
