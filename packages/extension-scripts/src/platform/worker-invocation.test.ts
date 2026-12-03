import { describe, expect, it } from "vitest";
import { workerInvocation } from "./worker-invocation.ts";

const entryPoint = "/tack/apps/cli/src/main.ts";
const workerArgument = "__tack-worker";

describe("worker invocation", () => {
  it("re-runs the CLI entry point behind the hidden worker argument under Bun, refusing the caller's .env", () => {
    expect(workerInvocation({ runtime: "bun", entryPoint, workerArgument })).toEqual([
      "--no-env-file",
      entryPoint,
      "__tack-worker",
    ]);
  });

  it("re-runs the CLI entry point under Node with no flag, since the worker compiles TypeScript", () => {
    expect(workerInvocation({ runtime: "node", entryPoint, workerArgument })).toEqual([
      entryPoint,
      "__tack-worker",
    ]);
  });

  it("starts a worker file a caller names instead of the entry point", () => {
    expect(
      workerInvocation({
        runtime: "bun",
        entryPoint,
        workerArgument,
        workerPath: "/fixtures/worker.ts",
      }),
    ).toEqual(["--no-env-file", "/fixtures/worker.ts"]);
  });
});
