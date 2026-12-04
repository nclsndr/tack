import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runTack } from "@tackup/cli/test/tack-process";
import type { CommandRequest, EvalTask, TaskContext } from "../src/contract.ts";
import { runProcess } from "../src/process.ts";

/** What npm prints for the one install the local context stands in for. */
const npmInstalled = "\nadded 1 package in 1s\n";

/**
 * A task context without Docker: a fresh world laid out as the runner lays it out, where `/world`
 * stands for its real path, and `tack`, alone or after `env NAME=value...`, runs this checkout.
 * On a `fresh` machine Tack keeps its state in `~/.tack`, as the runner's fresh machine does, and
 * `npm install --global @tackup/cli` succeeds without running: this checkout's Tack stands for
 * the package it installs. Any other `npm` command fails, as it would offline.
 */
export async function localContext({
  machine = "provisioned",
}: { machine?: NonNullable<EvalTask["machine"]> } = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tack-task-context-")));
  const world = join(root, "world");
  await Promise.all(
    (machine === "fresh" ? ["home"] : ["home", "state"]).map((path) =>
      mkdir(join(world, path), { recursive: true }),
    ),
  );
  const real = (text: string) => text.replaceAll("/world", world);
  const contained = (text: string) => text.replaceAll(world, "/world");
  const defaultState = machine === "fresh" ? undefined : join(world, "state");
  const context: TaskContext = {
    seed: 1,
    world,
    exec: async (request: CommandRequest) => {
      const argv = request.argv.map(real);
      const cwd = real(request.cwd);
      if (argv[0] === "npm")
        return argv.includes("install") && argv.includes("@tackup/cli")
          ? { exitCode: 0, stdout: npmInstalled, stderr: "" }
          : { exitCode: 1, stdout: "", stderr: "npm error code ENOTFOUND\n" };
      const at = argv.indexOf("tack");
      const settings = Object.fromEntries(
        (at === -1 ? [] : argv.slice(1, at)).map((word) => word.split("=", 2)),
      );
      const { exitCode, stdout, stderr } =
        at === -1
          ? await runProcess(["env", "-C", cwd, ...argv], {
              timeoutMs: 20_000,
              outputBytes: 1_048_576,
            })
          : await runTack(argv.slice(at + 1), {
              cwd,
              home: settings["HOME"] ?? join(world, "home"),
              state: settings["TACK_STATE_DIR"] ?? defaultState,
            });
      return { exitCode, stdout: contained(stdout), stderr: contained(stderr) };
    },
  };
  return { context, close: () => rm(root, { recursive: true, force: true }) };
}
