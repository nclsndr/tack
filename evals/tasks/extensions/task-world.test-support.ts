import type { CommandEvidence, CommandResult, EvalTask, TaskContext } from "../../src/contract.ts";
import { scoreGrade } from "../../src/plan.ts";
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
