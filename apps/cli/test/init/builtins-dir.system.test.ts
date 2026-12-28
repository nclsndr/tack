import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { currentVersionReport } from "../../src/version.ts";
import { runTack } from "#test/support/tack-process.ts";

const roots: Array<string> = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** A source run with its own home and state, and `TACK_BUILTINS_DIR` set to a folder of the test. */
const configuredWorld = () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "tack-builtins-dir-")));
  roots.push(root);
  const home = join(root, "home");
  mkdirSync(home);
  const builtins = join(root, "builtins");
  const tack = async (...args: ReadonlyArray<string>) => {
    const run = await runTack(args, {
      cwd: root,
      home,
      state: join(root, "state"),
      env: { TACK_BUILTINS_DIR: builtins },
    });
    expect(run.exitCode, run.stdout + run.stderr).toBe(0);
    return run.stdout;
  };
  return { home, builtins, copy: join(builtins, currentVersionReport().stamp), tack };
};

it("prints the guide of the edited copy under TACK_BUILTINS_DIR, with an enabled extension's", async () => {
  const { home, copy, tack } = configuredWorld();
  await tack("guide", "day-two");
  for (const file of ["skills/use-tack/references/day-two.md", "extensions/docs/guides/day-two.md"])
    writeFileSync(join(copy, file), `# Edited ${file}\n`);
  await tack("state", "init");
  await tack("extension", "enable", "docs");

  expect(await tack("guide", "day-two")).toContain(
    "# Edited skills/use-tack/references/day-two.md\n\n# Edited extensions/docs/guides/day-two.md",
  );
  expect(existsSync(join(home, ".tack"))).toBe(false);
});

/** A complete copy of another version's built-ins under `root`, made at `at`, in seconds. */
const older = (root: string, version: string, at: number) => {
  mkdirSync(join(root, version), { recursive: true });
  writeFileSync(join(root, version, ".tack-complete"), "");
  utimesSync(join(root, version, ".tack-complete"), at, at);
};

it("links the copy under TACK_BUILTINS_DIR and prunes there the copies nothing needs", async () => {
  const { home, builtins, copy, tack } = configuredWorld();
  const homeCopies = join(home, ".tack/builtins");
  for (const root of [builtins, homeCopies]) {
    older(root, "0.0.1", 1000);
    older(root, "0.0.2", 2000);
  }
  mkdirSync(join(home, ".claude"));

  await tack("init", "--adapter", "claude");
  await tack("sync", "--user", "--apply");

  expect(realpathSync(join(home, ".claude/skills/use-tack"))).toBe(join(copy, "skills/use-tack"));
  expect(readFileSync(join(home, ".claude/skills/use-tack/SKILL.md"), "utf8")).toContain(
    "name: use-tack",
  );
  expect(readdirSync(builtins).toSorted()).toEqual(["0.0.2", currentVersionReport().stamp]);
  expect(readdirSync(homeCopies).toSorted()).toEqual(["0.0.1", "0.0.2"]);
});

it("prunes no copy while a folder that may hold links cannot be read, and prunes once it is absent", async () => {
  const { home, builtins, tack } = configuredWorld();
  await tack("init", "--adapter", "claude");
  older(builtins, "0.0.1", 1000);
  older(builtins, "0.0.2", 2000);
  const skills = join(home, ".agents/skills");
  mkdirSync(skills, { recursive: true });
  symlinkSync(join(builtins, "0.0.1"), join(skills, "linked"));

  chmodSync(skills, 0o000);
  try {
    await tack("sync", "--user", "--apply");
  } finally {
    chmodSync(skills, 0o755);
  }
  expect(readdirSync(builtins).toSorted()).toEqual([
    "0.0.1",
    "0.0.2",
    currentVersionReport().stamp,
  ]);

  rmSync(join(home, ".agents"), { recursive: true });
  await tack("sync", "--user", "--apply");
  expect(readdirSync(builtins).toSorted()).toEqual(["0.0.2", currentVersionReport().stamp]);
});
