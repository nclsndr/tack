import { spawnSync } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evalPerson, isWorldPath, taskMachine } from "./machine.ts";
import { taskContainerArgs } from "./process.ts";

/** The image's global Git configuration, which every container reads. */
const imageGitConfig = join(import.meta.dirname, "../container/gitconfig");
/** Run Git as a container does: the image's global configuration and nothing of this machine's. */
const containerGit = (cwd: string, args: readonly string[]) => {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...Object.fromEntries(
        Object.entries(process.env).filter(([key]) => key.startsWith("GIT_") === false),
      ),
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: imageGitConfig,
    },
  });
  expect(result.stderr).toBe("");
  return result.stdout.trim();
};

describe("the eval machine's Git identity", () => {
  it("commits as the eval person when nothing names another", async () => {
    const repository = await mkdtemp(join(tmpdir(), "tack-eval-identity-"));
    containerGit(repository, ["init", "--quiet"]);
    containerGit(repository, ["commit", "--quiet", "--allow-empty", "-m", "Agent"]);

    expect(containerGit(repository, ["log", "-1", "--format=%an <%ae> %cn <%ce>"])).toBe(
      `${evalPerson.name} <${evalPerson.email}> ${evalPerson.name} <${evalPerson.email}>`,
    );
  });

  it("leaves an identity the repository or the command names in place", async () => {
    const repository = await mkdtemp(join(tmpdir(), "tack-eval-identity-"));
    containerGit(repository, ["init", "--quiet"]);
    containerGit(repository, ["config", "user.name", "Ada"]);
    containerGit(repository, ["config", "user.email", "ada@example.com"]);
    containerGit(repository, ["commit", "--quiet", "--allow-empty", "-m", "Repository"]);
    containerGit(repository, [
      "-c",
      "user.name=Grace",
      "-c",
      "user.email=grace@example.com",
      "commit",
      "--quiet",
      "--allow-empty",
      "-m",
      "Command",
    ]);

    expect(containerGit(repository, ["log", "--format=%an <%ae>"]).split("\n")).toEqual([
      "Grace <grace@example.com>",
      "Ada <ada@example.com>",
    ]);
  });
});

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
