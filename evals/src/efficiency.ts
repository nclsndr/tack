import type { TrialResult } from "./campaign.ts";
import type { CommandEvidence, TaskBudget } from "./contract.ts";
import { record } from "./plan.ts";
import { processCriteria, processScore, tackProcesses } from "./trajectory.ts";

/** What a list of commands spent: one tool call each, and the Tack processes they ran. */
export const spendOf = (commands: readonly CommandEvidence[]): TaskBudget => ({
  toolCalls: commands.length,
  tackCommands: tackProcesses(commands).length,
});

/** What one cell, a task with one profile in one arm, spent for each trial that passed. */
type EfficiencyRow = {
  taskId: string;
  /** The driver, model and effort, as `claude sonnet low`. */
  profile: string;
  arm: string;
  /** Scored trials: infrastructure exclusions and unstarted cells are left out. */
  trials: number;
  passes: number;
  /** The mean process score of the cell's trials, passed or not. */
  processScore: number;
  /**
   * The cell's whole spend, failed trials included, divided by its passes; `null` with no pass.
   * Tokens (input and output) and cost are `null` when one trial of the cell did not report them.
   */
  perPass: (TaskBudget & { tokens: number | null; costUsd: number | null }) | null;
};

/** A trial's input and output tokens, or `null` when its CLI reported either one as unknown. */
const tokensOf = (metadata: Readonly<Record<string, unknown>>) => {
  const usage = record(metadata["usage"] ?? {});
  const input = usage["input"];
  const output = usage["output"];
  return typeof input === "number" && typeof output === "number" ? input + output : null;
};
/** The sum of the values, or `null` when one of them is unknown. */
const sum = (values: readonly (number | null)[]) => {
  const known = values.filter((value) => value !== null);
  return known.length === values.length ? known.reduce((total, value) => total + value, 0) : null;
};

/**
 * The efficiency of each cell of the scored trials, in the order the cells first appear, so arms
 * of one task and profile compare row by row.
 */
export function efficiencyRows(
  results: readonly TrialResult[],
  budgets: Readonly<Record<string, TaskBudget | undefined>>,
): readonly EfficiencyRow[] {
  const scored = results.flatMap((result) =>
    result.excluded === false && result.execution !== null
      ? [{ result, execution: result.execution }]
      : [],
  );
  const cells = scored.reduce((groups, trial) => {
    const {
      taskId,
      profile: { driver, model, effort },
      arm,
    } = trial.result;
    const profile = `${driver} ${model} ${effort}`;
    const key = [taskId, profile, arm].join("\u0000");
    const cell = groups.get(key) ?? { taskId, profile, arm, trials: [] };
    groups.set(key, { ...cell, trials: [...cell.trials, trial] });
    return groups;
  }, new Map<string, { taskId: string; profile: string; arm: string; trials: typeof scored }>());
  return [...cells.values()].map(({ taskId, profile, arm, trials }) => {
    const passes = trials.filter(({ result }) => result.pass === true).length;
    const spends = trials.map(({ execution }) => spendOf(execution.commands));
    const tokens = sum(trials.map(({ execution }) => tokensOf(execution.metadata)));
    const costUsd = sum(trials.map(({ execution }) => execution.costUsd));
    return {
      taskId,
      profile,
      arm,
      trials: trials.length,
      passes,
      processScore:
        trials.reduce(
          (total, { execution }) =>
            total +
            processScore(
              processCriteria(execution.commands, budgets[taskId]?.unscoredProcess ?? []),
            ),
          0,
        ) / trials.length,
      perPass:
        passes === 0
          ? null
          : {
              toolCalls: spends.reduce((total, spend) => total + spend.toolCalls, 0) / passes,
              tackCommands: spends.reduce((total, spend) => total + spend.tackCommands, 0) / passes,
              tokens: tokens === null ? null : tokens / passes,
              costUsd: costUsd === null ? null : costUsd / passes,
            },
    };
  });
}

/** One spend per pass beside the budget's, as `11.0 (2.75× of 4)`. */
const againstBudget = (spent: number, budget: number | undefined) =>
  `${spent.toFixed(1)} (${budget === undefined ? "no budget" : `${(spent / budget).toFixed(2)}× of ${budget}`})`;

/**
 * The efficiency table of a report: per task, profile and arm, the passes, the mean process score,
 * and the tool calls, Tack commands, tokens and API-equivalent cost spent per pass. Tool calls and
 * Tack commands are compared with the task's budget, the golden path its oracle replays.
 */
export function renderEfficiency(
  results: readonly TrialResult[],
  budgets: Readonly<Record<string, TaskBudget | undefined>>,
): string {
  const rows = efficiencyRows(results, budgets).map((row) => {
    const budget = budgets[row.taskId];
    const spent =
      row.perPass === null
        ? ["no pass", "no pass", "no pass", "no pass"]
        : [
            againstBudget(row.perPass.toolCalls, budget?.toolCalls),
            againstBudget(row.perPass.tackCommands, budget?.tackCommands),
            row.perPass.tokens === null
              ? "unknown"
              : Math.round(row.perPass.tokens).toLocaleString("en-US"),
            row.perPass.costUsd === null ? "unknown" : `$${row.perPass.costUsd.toFixed(3)}`,
          ];
    return `| ${[
      row.taskId,
      row.profile,
      row.arm,
      `${row.passes} / ${row.trials}`,
      row.processScore.toFixed(2),
      ...spent,
    ].join(" | ")} |`;
  });
  return [
    "## Efficiency and process by task, profile and arm",
    "",
    "Spend per pass is the cell's whole spend, failed trials included, divided by its passes. The budget is the golden path as the task's oracle replays it: one tool call per command. Process is the mean share of process criteria met (previewed before apply, no repeated write, no reverted write), apart from passing.",
    "",
    "| Task | Profile | Arm | Passes | Process | Tool calls per pass | Tack commands per pass | Tokens per pass | API-equivalent USD per pass |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows,
    "",
  ].join("\n");
}
