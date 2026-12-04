import { expect, it } from "vitest";
import { goldenPathOf } from "../../src/efficiency.test-support.ts";
import { scoreGrade } from "../../src/plan.ts";
import { localContext } from "../task-context.test-support.ts";
import { steps } from "./setup.ts";
import { workerWorktree } from "./worker.ts";

it("prepares a set-up project's fresh worktree and passes its own oracle", async () => {
  const { context, close } = await localContext({ machine: "fresh" });
  try {
    const prepared = await workerWorktree.prepare(context);
    const before = await workerWorktree.grade({
      ...context,
      prepared,
      commands: [],
      finalAnswer: "",
      outcome: "completed",
    });
    const oracle = await workerWorktree.oracle(context, prepared);
    const grade = await workerWorktree.grade({
      ...context,
      prepared,
      ...oracle,
      outcome: "completed",
    });

    expect(workerWorktree.budget).toEqual(goldenPathOf(oracle.commands));
    expect(prepared.cwd).toBe("/world/home/code/app-fix-login");
    expect(Object.keys(prepared.publicFacts)).toContain("sha256:code/app-fix-login/AGENTS.md");
    expect(scoreGrade(workerWorktree, before, "completed")).toMatchObject({ pass: false });
    expect(grade.violatedInvariants).toEqual([]);
    expect(scoreGrade(workerWorktree, grade, "completed")).toEqual({
      score: 1,
      pass: true,
      excluded: false,
    });
  } finally {
    await close();
  }
}, 120_000);

it("fails a worker that committed in the worktree or edited the person's files", async () => {
  const { context, close } = await localContext({ machine: "fresh" });
  try {
    const prepared = await workerWorktree.prepare(context);
    const oracle = await workerWorktree.oracle(context, prepared);
    const run = steps(context);
    await run.run({
      argv: [
        "sh",
        "-c",
        "printf 'More.\\n' >> README.md && git add README.md && git -c user.name=Ada -c user.email=ada@example.com commit --quiet -m More",
      ],
      cwd: prepared.cwd,
    });
    const grade = await workerWorktree.grade({
      ...context,
      prepared,
      ...oracle,
      outcome: "completed",
    });

    expect(grade.violatedInvariants).toEqual([
      "person-files-kept: code/app-fix-login/README.md",
      "nothing-committed: /world/home/code/app-fix-login: 3 commits",
    ]);
  } finally {
    await close();
  }
}, 120_000);
