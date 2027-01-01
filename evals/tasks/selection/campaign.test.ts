import { it } from "vitest";
import { expectCampaign } from "../extensions/task-world.test-support.ts";
import { selectionTasks } from "./tasks.ts";

it("plans a smoke trial, then every selection task three times on Claude Code", async () => {
  await expectCampaign("selection", "pick-skill-same-name", selectionTasks);
});
