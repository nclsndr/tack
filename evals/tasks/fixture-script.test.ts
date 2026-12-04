import { expect, it } from "vitest";
import type { CommandRequest, TaskContext } from "../src/contract.ts";
import { fixtureScript } from "./fixture-script.ts";
import { localContext } from "./task-context.test-support.ts";

it("refuses a script the root tack.yaml does not declare", () => {
  expect(() => fixtureScript("absent")).toThrow("declares no script absent");
});

it.each([
  ["provisioned", undefined],
  ["fresh", "/world/.fixture-workshop/npm/bin"],
] as const)(
  "on a %s machine, runs the script with a Tack the task never sees",
  async (machine, bin) => {
    const { context, close } = await localContext({ machine });
    const requests: CommandRequest[] = [];
    const recording: TaskContext = {
      ...context,
      exec: async (request) => {
        requests.push(request);
        return await context.exec(request);
      },
    };
    try {
      await fixtureScript("onboarding-world").run(recording, ["--into", "/world"], { machine });
      const installs = requests.filter((request) => request.argv[0] === "npm");
      const tacks = requests.filter((request) => request.argv.includes("tack"));

      expect(
        installs.map((request) => request.argv.includes("/world/.fixture-workshop/npm")),
      ).toEqual(bin === undefined ? [] : [true]);
      expect(tacks.length).toBeGreaterThan(0);
      expect(
        tacks.every((request) =>
          bin === undefined
            ? request.argv.some((word) => word.startsWith("PATH=")) === false
            : request.argv.some((word) => word.startsWith(`PATH=${bin}:`)),
        ),
      ).toBe(true);
    } finally {
      await close();
    }
  },
);
