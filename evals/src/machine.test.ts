import { describe, expect, it } from "vitest";
import { isWorldPath, taskMachine } from "./machine.ts";
import { taskContainerArgs } from "./process.ts";

const argsOf = (task: Parameters<typeof taskMachine>[0]) =>
  taskContainerArgs("task", "image", "/tmp/world", taskMachine(task), {
    builtins: "/tmp/builtins",
  }).join(" ");

describe("task machine", () => {
  it("starts with Tack's state directory unless the task asks for a fresh one", () => {
    expect(taskMachine({}).start).toBe("provisioned");
    expect(argsOf({})).toContain("--env TACK_STATE_DIR=/world/state");
    expect(argsOf({})).not.toContain("type=tmpfs");
  });

  it("starts fresh without a state directory or the image's Tack, and with time to install it", () => {
    const args = argsOf({ machine: "fresh" });

    expect(args).not.toContain("TACK_STATE_DIR");
    expect(args).toContain("--mount type=tmpfs,target=/opt/tack/bin,readonly");
    expect(args).toContain("--mount type=tmpfs,target=/opt/tack/lib,readonly");
    expect(taskMachine({ machine: "fresh" }).commandSeconds).toBeGreaterThan(
      taskMachine({}).commandSeconds,
    );
  });

  it("trusts exactly the Git repositories the task lists", () => {
    expect(argsOf({})).not.toContain("safe.directory");

    const args = argsOf({ safeDirectories: ["/world/app", "/world/kit"] });

    expect(args).toContain("--env GIT_CONFIG_COUNT=4");
    expect(args).toContain(
      "--env GIT_CONFIG_KEY_2=safe.directory --env GIT_CONFIG_VALUE_2=/world/app",
    );
    expect(args).toContain(
      "--env GIT_CONFIG_KEY_3=safe.directory --env GIT_CONFIG_VALUE_3=/world/kit",
    );
  });
});

it.each([
  ["/world", true],
  ["/world/app", true],
  ["/world/../etc", false],
  ["/worldly", false],
  ["app", false],
])("tells that %s is inside the world: %s", (path, inside) => {
  expect(isWorldPath(path)).toBe(inside);
});
