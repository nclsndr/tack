import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { loadCampaign } from "../src/campaign-file.ts";
import { planCampaign } from "../src/plan.ts";
import { dayTwoTasks } from "./day-two/tasks.ts";
import { suite } from "./index.ts";

const campaign = fileURLToPath(new URL("../campaigns/copilot.json", import.meta.url));

it("plans report-version, then every day-two task, once on each Copilot model under an AI credit cap", async () => {
  const plan = planCampaign(await loadCampaign(campaign), suite);
  const stage = (id: string) => plan.trials.filter((trial) => trial.stage === id);
  const models = ["mai-code-2", "gemini-4-neon", "fusion"];

  expect(stage("smoke").map((trial) => [trial.taskId, trial.profile.model])).toEqual(
    models.map((model) => ["report-version", model]),
  );
  expect(stage("day-two")).toHaveLength(dayTwoTasks.length * models.length);
  expect(new Set(stage("day-two").map((trial) => trial.taskId))).toEqual(
    new Set(dayTwoTasks.map((task) => task.taskId)),
  );
  expect(plan.trials.every((trial) => trial.profile.driver === "copilot")).toBe(true);
  // Copilot enforces no turn limit or USD budget: every trial runs under an AI credit cap instead.
  expect(
    plan.trials.every(
      (trial) =>
        trial.limits.aiCredits !== undefined &&
        trial.limits.maxTurns === undefined &&
        trial.limits.budgetUsd === undefined,
    ),
  ).toBe(true);
});
