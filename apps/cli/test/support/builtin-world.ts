import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, expect } from "vitest";
import { runTackInProcess } from "./host-runner.ts";
import { decodeEnvelope } from "./envelope.ts";
import { runTack, type TackRun } from "./tack-process.ts";
import { LiveTestLayer } from "./live-test-layer.ts";
import { stateOptionsAt } from "./state-fixture.ts";
import { enableAdapters } from "../../src/features/reconciliation/adapter.test-support.ts";

const roots: Array<string> = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** Whether a {@link builtinWorld} runs `tack` as a child process or in the test process. */
export type TackRunner = "process" | "in-process";

/** The bundled skills that every catalog lists. */
export const builtinSkills = [
  "author-tack-profiles",
  "manage-tack-sources",
  "prepare-tack-checkout",
  "use-tack",
] as const;

/**
 * A throwaway home and state with the Claude Code, Codex and Cursor adapters enabled and no source
 * registered. `base` decides where the fixture lives and therefore how its source path sorts
 * against the built-in source; it is a temporary folder, never one of this repository.
 */
export const builtinWorld = async (runner: TackRunner, base = tmpdir()) => {
  const root = realpathSync(mkdtempSync(join(base, ".tack-builtin-test-")));
  roots.push(root);
  const home = join(root, "home");
  mkdirSync(home);
  const state = join(root, "state");
  type Place = { readonly home: string; readonly state: string };
  const tack = (args: ReadonlyArray<string>, place: Place = { home, state }): Promise<TackRun> =>
    runner === "process"
      ? runTack(args, { cwd: root, ...place })
      : Effect.runPromise(runTackInProcess(args, { cwd: root, ...place }));
  /** Runs `tack` in the text view. */
  const text = (args: ReadonlyArray<string>) => tack(["--state-dir", state, ...args]);
  /** Runs `tack --json` as `run` does, with another home and state directory. */
  const runIn = async (place: Place, args: ReadonlyArray<string>, exitCode = 0) => {
    const result = await tack(["--json", "--state-dir", place.state, ...args], place);
    expect(result.stderr).toBe("");
    expect(result.exitCode, result.stdout).toBe(exitCode);
    return decodeEnvelope(result.stdout);
  };
  /** Runs `tack --json`, requires the exit status and an empty stderr, and returns the envelope. */
  const run = (args: ReadonlyArray<string>, exitCode = 0) => runIn({ home, state }, args, exitCode);
  const addSkill = (name: string, metadata = "") => {
    const source = join(root, "source");
    const directory = join(source, "skills", name);
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      join(source, "tack.yaml"),
      "version: 1\nname: source\nskills:\n  - path: skills\n",
    );
    writeFileSync(
      join(directory, "SKILL.md"),
      `---\nname: ${name}\ndescription: Example skill\n${metadata}---\n`,
    );
    return source;
  };
  /**
   * Registers the source with no skill, then gives it the skill `name`, as a later edit would:
   * `source add` refuses a source whose skill takes a name another source holds, such as a built-in
   * skill's. Returns the source's folder.
   */
  const addThenGiveSkill = async (name: string) => {
    const source = join(root, "source");
    mkdirSync(join(source, "skills"), { recursive: true });
    writeFileSync(
      join(source, "tack.yaml"),
      "version: 1\nname: source\nskills:\n  - path: skills\n",
    );
    await run(["source", "add", source, "--apply"]);
    return addSkill(name);
  };
  const link = (name: string, adapter = ".agents") => join(home, adapter, "skills", name);
  await run(["state", "init"]);
  // Only the setting: `adapter enable --apply` would also link the built-in skills.
  await Effect.runPromise(
    enableAdapters(stateOptionsAt(state, home), ["claude", "codex", "cursor"]).pipe(
      Effect.provide(LiveTestLayer),
    ),
  );
  return { root, home, run, runIn, text, addSkill, addThenGiveSkill, link };
};
