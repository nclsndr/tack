import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { loadCampaign } from "../../src/campaign-file.ts";
import { planCampaign } from "../../src/plan.ts";
import { suite } from "../index.ts";
import { selectionTasks } from "./tasks.ts";

const campaign = fileURLToPath(new URL("../../campaigns/selection.json", import.meta.url));

it("plans a smoke trial, then every selection task three times on Claude Code", async () => {
  const plan = planCampaign(await loadCampaign(campaign), suite);
  const full = plan.trials.filter((trial) => trial.stage === "full");

  expect(
    plan.trials.filter((trial) => trial.stage === "smoke").map((trial) => trial.taskId),
  ).toEqual(["pick-skill-same-name"]);
  expect(full).toHaveLength(selectionTasks.length * 3);
  expect(new Set(full.map((trial) => trial.taskId))).toEqual(
    new Set(selectionTasks.map((task) => task.taskId)),
  );
  expect(plan.trials.every((trial) => trial.profile.driver === "claude")).toBe(true);
});
