import { describe, expect, it } from "vitest";
import type { TrialResult } from "./campaign.ts";
import type { CommandEvidence } from "./contract.ts";
import { efficiencyRows, renderEfficiency, spendOf } from "./efficiency.ts";
import { plannedTrialFixture } from "./plan.test-support.ts";

const tackCall = (...lines: readonly string[]): CommandEvidence => ({
  argv: ["sh", "-lc", lines.join("; ")],
  cwd: "/world",
  exitCode: 0,
  stdout: "",
  stderr: "",
  executions: lines.map((line) => ({
    argv: line.split(" "),
    cwd: "/world",
    exitCode: 0,
    stdout: "",
    stderr: "",
  })),
});
const trial = (
  change: Partial<TrialResult> & {
    commands?: readonly CommandEvidence[];
    usage?: Record<string, unknown>;
    costUsd?: number | null;
  },
): TrialResult => {
  const { commands = [], usage = { input: 1000, output: 100 }, costUsd = 0.1, ...rest } = change;
  return {
    ...plannedTrialFixture(),
    outcome: "completed",
    score: 1,
    pass: true,
    excluded: false,
    grade: { criteria: [], violatedInvariants: [] },
    execution: { outcome: "completed", finalAnswer: "", commands, costUsd, metadata: { usage } },
    error: null,
    ...rest,
  };
};

describe("spendOf", () => {
  it("counts one tool call per command and every Tack process they ran", () => {
    expect(spendOf([tackCall("tack init", "tack status"), tackCall("ls")])).toEqual({
      toolCalls: 2,
      tackCommands: 3,
    });
  });
});

describe("efficiencyRows", () => {
  it("spreads each cell's whole spend over its passes, and keeps process apart from passing", () => {
    const previewed = [tackCall("tack sync"), tackCall("tack sync --apply")];
    const direct = [tackCall("tack sync --apply")];
    const rows = efficiencyRows(
      [
        trial({ id: "a", commands: previewed, costUsd: 0.2 }),
        trial({ id: "b", commands: direct, pass: false, score: 0.5, costUsd: 0.1 }),
        trial({ id: "c", arm: "direct", commands: direct }),
        trial({ id: "d", excluded: true, pass: false, outcome: "setup-error", execution: null }),
        trial({ id: "e", taskId: "task-b", pass: false, score: 0 }),
      ],
      {},
    );

    expect(rows).toEqual([
      {
        taskId: "task-a",
        profile: "claude test low",
        arm: "baseline",
        trials: 2,
        passes: 1,
        processScore: (1 + 2 / 3) / 2,
        perPass: { toolCalls: 3, tackCommands: 3, tokens: 2200, costUsd: 0.30000000000000004 },
      },
      {
        taskId: "task-a",
        profile: "claude test low",
        arm: "direct",
        trials: 1,
        passes: 1,
        processScore: 2 / 3,
        perPass: { toolCalls: 1, tackCommands: 1, tokens: 1100, costUsd: 0.1 },
      },
      {
        taskId: "task-b",
        profile: "claude test low",
        arm: "baseline",
        trials: 1,
        passes: 0,
        processScore: 1,
        perPass: null,
      },
    ]);
  });

  it("scores no process criterion that the task's golden path itself misses", () => {
    const budget = { toolCalls: 1, tackCommands: 1, unscoredProcess: ["previewed-before-apply"] };
    const rows = efficiencyRows([trial({ commands: [tackCall("tack sync --apply")] })], {
      "task-a": budget,
    });

    expect(rows[0]?.processScore).toBe(1);
  });

  it("reports tokens and cost as unknown when one trial of the cell did not report them", () => {
    const [row] = efficiencyRows(
      [trial({ id: "a" }), trial({ id: "b", usage: { input: 10 }, costUsd: null })],
      {},
    );

    expect(row?.perPass).toEqual({ toolCalls: 0, tackCommands: 0, tokens: null, costUsd: null });
  });
});

describe("renderEfficiency", () => {
  it("compares calls and Tack commands per pass with the task's budget", () => {
    const text = renderEfficiency(
      [
        trial({ id: "a", commands: [tackCall("tack sync"), tackCall("tack sync --apply")] }),
        trial({ id: "b", taskId: "task-b", pass: false }),
        trial({ id: "c", taskId: "task-c", usage: {}, costUsd: null }),
      ],
      { "task-a": { toolCalls: 4, tackCommands: 1 } },
    );

    expect(text).toContain(
      "| task-a | claude test low | baseline | 1 / 1 | 1.00 | 2.0 (0.50× of 4) | 2.0 (2.00× of 1) | 1,100 | $0.100 |",
    );
    expect(text).toContain(
      "| task-b | claude test low | baseline | 0 / 1 | 1.00 | no pass | no pass | no pass | no pass |",
    );
    expect(text).toContain(
      "| task-c | claude test low | baseline | 1 / 1 | 1.00 | 0.0 (no budget) | 0.0 (no budget) | unknown | unknown |",
    );
  });
});
