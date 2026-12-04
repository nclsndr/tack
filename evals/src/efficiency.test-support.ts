import type { CommandEvidence, TaskBudget } from "./contract.ts";
import { spendOf } from "./efficiency.ts";
import { processCriteria } from "./trajectory.ts";

/**
 * The budget a task's oracle commands give it: what they spend, and the process criteria they
 * miss, which its trials are then not scored on. Each task's oracle test compares its declared
 * budget with this.
 */
export const goldenPathOf = (commands: readonly CommandEvidence[]): TaskBudget => {
  const missed = processCriteria(commands, []).flatMap((criterion) =>
    criterion.satisfied === true ? [] : [criterion.criterionId],
  );
  return { ...spendOf(commands), ...(missed.length === 0 ? {} : { unscoredProcess: missed }) };
};
