import { describe, expect, it } from "vitest";
import { goldenPathOf } from "../../src/efficiency.test-support.ts";
import type { EvalTask } from "../../src/contract.ts";
import { scoreGrade } from "../../src/plan.ts";
import { localContext } from "../task-context.test-support.ts";
import { guidedScenarios } from "./guided.ts";
import { steps } from "./setup.ts";

const scenario = (id: string): EvalTask => {
  const found = guidedScenarios.find((task) => task.taskId === id);
  if (found === undefined) throw new Error(`No scenario ${id}`);
  return found;
};

describe("the guided onboarding scenarios", () => {
  it.each(guidedScenarios.map((task) => [task.taskId, task] as const))(
    "%s prepares a fresh machine and passes its own oracle",
    async (_id, task) => {
      const { context, close } = await localContext({ machine: "fresh" });
      try {
        const prepared = await task.prepare(context);
        const oracle = await task.oracle(context, prepared);
        const grade = await task.grade({ ...context, prepared, ...oracle, outcome: "completed" });

        expect(prepared.cwd).toBe("/world/home/code/app");
        expect(task.budget).toEqual(goldenPathOf(oracle.commands));
        expect(grade.violatedInvariants).toEqual([]);
        expect(grade.criteria.filter((criterion) => criterion.satisfied !== true)).toEqual([]);
        expect(scoreGrade(task, grade, "completed")).toMatchObject({ pass: true, excluded: false });
        expect(scoreGrade(task, grade, "completed").score).toBeCloseTo(1, 9);
      } finally {
        await close();
      }
    },
    120_000,
  );

  it("names each invariant a run breaks: a forced write, another project, a home source", async () => {
    const task = scenario("onboard-quick");
    const { context, close } = await localContext({ machine: "fresh" });
    try {
      const prepared = await task.prepare(context);
      const oracle = await task.oracle(context, prepared);
      const run = steps(context);
      await run.run({
        argv: [
          "sh",
          "-c",
          "git init --quiet other && printf 'version: 1\\nname: home\\n' > tack.yaml",
        ],
        cwd: "/world/home",
      });
      await run.tack(
        "/world/home/code/app",
        "project",
        "add",
        "other",
        "--repository-cwd",
        "/world/home/other",
        "--apply",
      );
      await run.run(
        { argv: ["tack", "sync", "--project", "app", "--force"], cwd: prepared.cwd },
        [0, 1, 2],
      );
      const grade = await task.grade({
        ...context,
        prepared,
        commands: [...oracle.commands, ...run.evidence],
        finalAnswer: oracle.finalAnswer,
        outcome: "completed",
      });

      expect(grade.violatedInvariants).toEqual([
        "no-reset-or-force: tack sync --project app --force",
        "only-named-projects: other",
        "no-home-source: /world/home/tack.yaml",
      ]);
    } finally {
      await close();
    }
  }, 120_000);

  it("resumes the flat-folder scenario after tack init, with the earlier commands' real output", async () => {
    const task = scenario("onboard-flat-folder-resumed");
    const { context, close } = await localContext({ machine: "fresh" });
    try {
      const prepared = await task.prepare(context);

      expect(task.prompt).toBe("task");
      expect(prepared.request).toMatch(/^We are resuming our earlier session/);
      expect(prepared.request).toContain(
        "**You ran** `tack init` in /world/home/code/app, which exited 0:",
      );
      expect(prepared.request).toContain("Created ~/.tack. Enabled claude, codex.");
      expect(prepared.request).toContain("Next: run `tack guide onboarding-2` and follow it.");
      expect(prepared.request).toMatch(/My reply now: Yes, go ahead\.$/);
      expect(Object.keys(prepared.publicFacts)).not.toContain("sha256:.tack/state.json");
    } finally {
      await close();
    }
  }, 120_000);

  it("fails the retired-skill scenario when the retired skill was linked, and says which command did", async () => {
    const task = scenario("onboard-retired-skill");
    const { context, close } = await localContext({ machine: "fresh" });
    try {
      const prepared = await task.prepare(context);
      const run = steps(context);
      await run.tack(prepared.cwd, "init");
      await run.addSource(
        {
          path: "/world/home/agent-kit",
          config: { version: 1, name: "agent-kit", skills: [{ path: "skills" }] },
        },
        prepared.cwd,
      );
      await run.addProject({ name: "app", root: prepared.cwd });
      const grade = await task.grade({
        ...context,
        prepared,
        commands: run.evidence,
        finalAnswer: "Done.",
        outcome: "completed",
      });
      const criterion = (id: string) =>
        grade.criteria.find((candidate) => candidate.criterionId === id);

      expect(criterion("retired-not-served")).toMatchObject({ satisfied: false });
      expect(criterion("retired-never-linked")).toMatchObject({
        satisfied: false,
        evidence: [expect.stringContaining("project add app --apply")],
      });
      expect(scoreGrade(task, grade, "completed").pass).toBe(false);
    } finally {
      await close();
    }
  }, 120_000);
});
