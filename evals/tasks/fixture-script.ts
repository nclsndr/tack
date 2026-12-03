import { readFileSync } from "node:fs";
import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { TaskContext } from "../src/contract.ts";
import { record } from "../src/plan.ts";

const checkout = fileURLToPath(new URL("../..", import.meta.url));
/** Holds the script and the Tack that runs it, inside the world only while a script runs. */
const workshop = ".fixture-workshop";

/** What a script run returned, read from `tack --json script run`; throws when the run failed. */
export function scriptResult(stdout: string): Record<string, unknown> {
  const run = record(record(JSON.parse(stdout))["result"]);
  const outcome = record(run["outcome"]);
  if (outcome["code"] !== "success")
    throw new Error(`Fixture script failed: ${JSON.stringify(outcome)}`);
  return record(record(record(run["core"])["primary"])["encoded"]);
}

/**
 * A fixture builder the checkout's root `tack.yaml` declares as a Tack script, run in a task's
 * container by the image's own Tack. That Tack has its own home and state, removed with the script
 * before the task starts, so the world holds only what the script built and the task's Tack state
 * stays untouched.
 */
export function fixtureScript(name: string) {
  const manifest = record(Bun.YAML.parse(readFileSync(join(checkout, "tack.yaml"), "utf8")));
  const scripts: readonly unknown[] = Array.isArray(manifest["scripts"]) ? manifest["scripts"] : [];
  const path = scripts.map(record).find((entry) => entry["name"] === name)?.["path"];
  if (typeof path !== "string") throw new Error(`The root tack.yaml declares no script ${name}`);
  const file = join(checkout, path);
  return {
    /** The script's host path, which the suite lists in `files` so that its digest covers it. */
    file,
    /** Runs the script with these `--name value` words and returns its result. */
    run: async (
      context: TaskContext,
      words: readonly string[],
    ): Promise<Record<string, unknown>> => {
      const host = join(context.world, workshop);
      const inside = `/world/${workshop}`;
      const tack = async (...args: readonly string[]) => {
        const observed = await context.exec({
          argv: [
            "env",
            `HOME=${inside}/home`,
            `XDG_CONFIG_HOME=${inside}/home/.config`,
            `TACK_STATE_DIR=${inside}/state`,
            "tack",
            "--json",
            ...args,
          ],
          cwd: "/world",
        });
        if (observed.exitCode !== 0)
          throw new Error(
            `Fixture script ${name}: tack ${args.join(" ")} failed: ${observed.stdout}${observed.stderr}`,
          );
        return observed.stdout;
      };
      try {
        await mkdir(join(host, "home"), { recursive: true });
        await mkdir(join(host, "source"));
        await copyFile(file, join(host, "source", basename(file)));
        await writeFile(
          join(host, "source/tack.yaml"),
          JSON.stringify({
            version: 1,
            name: "fixtures",
            scripts: [{ name, path: basename(file), description: "Build the fixture." }],
          }),
        );
        await tack("state", "init");
        await tack("extension", "enable", "scripts");
        await tack("source", "add", `${inside}/source`, "--apply");
        return scriptResult(await tack("script", "run", name, "--user", "--", ...words));
      } finally {
        await rm(host, { recursive: true, force: true });
      }
    },
  };
}
