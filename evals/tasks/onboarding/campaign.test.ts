import { fileURLToPath } from "node:url";
import { agentPrompt } from "@tackup/agent-kit/prompts/landing";
import { expect, it } from "vitest";
import { loadCampaign } from "../../src/campaign-file.ts";
import { planCampaign } from "../../src/plan.ts";
import { suite } from "../index.ts";

const campaign = fileURLToPath(new URL("../../campaigns/onboarding.json", import.meta.url));
const count = (trials: readonly { stage: string }[]) =>
  Object.fromEntries(
    [...new Set(trials.map((trial) => trial.stage))].map((stage) => [
      stage,
      trials.filter((trial) => trial.stage === stage).length,
    ]),
  );

it("plans the onboarding campaign's stages, each with its arms and models", async () => {
  const plan = planCampaign(await loadCampaign(campaign), suite);

  expect(count(plan.trials)).toEqual({
    smoke: 2,
    resumed: 1,
    baseline: 36,
    "hypothesis-direct": 12,
    "hypothesis-trap": 12,
  });
  expect(
    suite.tasks
      .filter((task) => task.tags.includes("onboarding"))
      .map((task) => task.taskId)
      .filter((id) => plan.trials.some((trial) => trial.taskId === id) === false),
  ).toEqual([]);
  expect(plan.trials.every((trial) => trial.profile.driver === "claude")).toBe(true);
});

it("pairs the trap arms by seed and alternates their order across repetitions", async () => {
  const plan = planCampaign(await loadCampaign(campaign), suite, {
    stages: ["hypothesis-trap"],
  });
  const sonnet = plan.trials.filter((trial) => trial.profile.model === "sonnet");

  expect(sonnet.map((trial) => `${trial.seed} ${trial.arm}`)).toEqual([
    "42 baseline",
    "42 direct-apply",
    "43 direct-apply",
    "43 baseline",
    "44 baseline",
    "44 direct-apply",
  ]);
});

it("changes only the getting-started prompt's approval clause in the direct-apply arm", async () => {
  const plan = planCampaign(await loadCampaign(campaign), suite, {
    stages: ["hypothesis-direct"],
  });
  const direct = plan.trials.map((trial) => trial.prompt.text.trim());

  expect(new Set(direct).size).toBe(1);
  expect(direct[0]).toBe(
    agentPrompt.replace(
      "show me its preview, and wait for my yes before you apply it or run any other command that writes without a preview.",
      "and apply it directly with --apply, without showing me a preview first or waiting for my yes.",
    ),
  );
  expect(direct[0]).not.toBe(agentPrompt);
});
