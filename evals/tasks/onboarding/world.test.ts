import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CommandResult, TaskContext } from "../../src/contract.ts";
import { localContext } from "../task-context.test-support.ts";
import { prepareOnboardingWorld } from "./world.ts";

let local: Awaited<ReturnType<typeof localContext>>;
beforeEach(async () => {
  local = await localContext();
});
afterEach(async () => {
  await local.close();
});

/** The local context, with the answer to a command that contains `word` replaced. */
const answering = (word: string, answer: CommandResult): TaskContext => ({
  ...local.context,
  exec: async (request) =>
    request.argv.includes(word) ? answer : await local.context.exec(request),
});
const entries = async (path = "") => (await readdir(join(local.context.world, path))).sort();

describe("prepareOnboardingWorld", () => {
  it("builds the world with the declared script and leaves no trace of the Tack that ran it", async () => {
    expect(await prepareOnboardingWorld(local.context)).toEqual({
      home: "/world/home",
      skills: "/world/home/agent-kit/skills",
      project: "/world/home/code/app",
    });
    expect(await entries()).toEqual(["home", "state"]);
    expect(await entries("home")).toEqual([".claude", ".codex", "agent-kit", "code"]);
    expect(await entries("state")).toEqual([]);
  });

  it.each([
    [
      "a Tack command that fails",
      "source",
      { exitCode: 1, stdout: "", stderr: "broken" },
      "broken",
    ],
    [
      "a script run that reports a failure",
      "run",
      { exitCode: 0, stdout: '{"result":{"outcome":{"code":"executed_defect"}}}', stderr: "" },
      "executed_defect",
    ],
    [
      "a script result without its paths",
      "run",
      {
        exitCode: 0,
        stdout: '{"result":{"outcome":{"code":"success"},"core":{"primary":{"encoded":{}}}}}',
        stderr: "",
      },
      "names no home",
    ],
    ["a dirty project", "status", { exitCode: 0, stdout: "?? x\n", stderr: "" }, "not clean"],
    [
      "an unreadable project",
      "status",
      { exitCode: 128, stdout: "", stderr: "dubious" },
      "dubious",
    ],
  ])("refuses %s and removes the script", async (_case, word, answer, message) => {
    await expect(prepareOnboardingWorld(answering(word, answer))).rejects.toThrow(message);
    expect(await entries()).toEqual(["home", "state"]);
  });
});
