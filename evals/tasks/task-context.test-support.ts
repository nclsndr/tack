import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runTack } from "@tackup/cli/test/tack-process";
import type { CommandRequest, TaskContext } from "../src/contract.ts";
import { runProcess } from "../src/process.ts";

/**
 * A task context without Docker: a fresh world laid out as the runner lays it out, where `/world`
 * stands for its real path, and `tack`, alone or after `env NAME=value...`, runs this checkout.
 */
export async function localContext() {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tack-task-context-")));
  const world = join(root, "world");
  await Promise.all(["home", "state"].map((path) => mkdir(join(world, path), { recursive: true })));
  const real = (text: string) => text.replaceAll("/world", world);
  const contained = (text: string) => text.replaceAll(world, "/world");
  const context: TaskContext = {
    seed: 1,
    world,
    exec: async (request: CommandRequest) => {
      const argv = request.argv.map(real);
      const cwd = real(request.cwd);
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
              state: settings["TACK_STATE_DIR"] ?? join(world, "state"),
            });
      return { exitCode, stdout: contained(stdout), stderr: contained(stderr) };
    },
  };
  return { context, close: () => rm(root, { recursive: true, force: true }) };
}
