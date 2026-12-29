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
import { decodeEnvelope } from "#test/support/envelope.ts";
import { runTack } from "#test/support/tack-process.ts";

const roots: Array<string> = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/**
 * A source run with its own home and state, and `TACK_BUILTINS_DIR` set to the folder `location`
 * names in the test's own. `tack` expects success; `run` returns whatever happened.
 */
const configuredWorld = (location = "builtins") => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "tack-builtins-dir-")));
  roots.push(root);
  const home = join(root, "home");
  mkdirSync(home);
  const state = join(root, "state");
  const builtins = join(root, location);
  const run = (...args: ReadonlyArray<string>) =>
    runTack(args, { cwd: root, home, state, env: { TACK_BUILTINS_DIR: builtins } });
  const tack = async (...args: ReadonlyArray<string>) => {
    const { exitCode, stdout, stderr } = await run(...args);
    expect(exitCode, stdout + stderr).toBe(0);
    return stdout;
  };
  return { home, state, builtins, copy: join(builtins, currentVersionReport().stamp), run, tack };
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

/** What keeps a run from making its copy, how to set it up, and how to repair it. */
const copyBlockers = [
  {
    blocker: "a read-only home",
    location: "home/.tack/builtins",
    block: ({ home }: { readonly home: string }) => chmodSync(home, 0o555),
    repair: ({ home }: { readonly home: string }) => chmodSync(home, 0o755),
    left: [],
  },
  {
    blocker: "a read-only folder that holds only an older version",
    location: "builtins",
    block: ({ builtins }: { readonly builtins: string }) => {
      older(builtins, "0.0.1", 1000);
      chmodSync(builtins, 0o555);
    },
    repair: ({ builtins }: { readonly builtins: string }) => chmodSync(builtins, 0o755),
    left: ["0.0.1"],
  },
  {
    blocker: "a file where the folder should be",
    location: "builtins",
    block: ({ builtins }: { readonly builtins: string }) => writeFileSync(builtins, ""),
    repair: ({ builtins }: { readonly builtins: string }) => rmSync(builtins),
    left: [],
  },
];

it.each(copyBlockers)(
  "names the folder it cannot copy the built-ins into, and still prints its version and help: $blocker",
  async ({ location, block, repair, left }) => {
    const world = configuredWorld(location);
    const { home, state, builtins, copy, run, tack } = world;
    mkdirSync(join(home, ".claude"));
    block(world);
    try {
      const [version, help, commandHelp, status, ...refused] = await Promise.all([
        tack("--version"),
        tack("--help"),
        tack("sync", "--help"),
        run("status", "--json"),
        run("doctor"),
        run("guide", "day-two"),
        run("init"),
      ]);
      expect(version).toContain(currentVersionReport().stamp);
      expect(help).toContain("create and remove links");
      expect(commandHelp).toContain("--apply");
      for (const { exitCode, stdout, stderr } of refused) {
        expect({ exitCode, stderr }, stdout).toEqual({ exitCode: 3, stderr: "" });
        // The text view shortens the home to `~` and wraps long paths.
        expect(stdout.replace(/\s+/g, "")).toContain(builtins.replace(home, "~"));
        expect(stdout).toContain("TACK_BUILTINS_DIR");
      }
      expect(status.exitCode).toBe(3);
      expect(decodeEnvelope(status.stdout)).toMatchObject({
        classification: "persistence",
        diagnostics: [
          { code: "builtin-copy-failed", severity: "error", details: { path: builtins } },
        ],
      });
      expect(existsSync(state)).toBe(false);
    } finally {
      repair(world);
    }

    expect(existsSync(builtins) ? readdirSync(builtins) : []).toEqual(left);
    await tack("init");
    expect(realpathSync(join(home, ".claude/skills/use-tack"))).toBe(join(copy, "skills/use-tack"));
    expect(readdirSync(builtins).toSorted()).toEqual([...left, currentVersionReport().stamp]);
  },
);

it("runs from a complete copy in a read-only folder", async () => {
  const { builtins, tack } = configuredWorld();
  await tack("guide");
  chmodSync(builtins, 0o555);
  try {
    expect(await tack("guide", "day-two")).toContain("# ");
    await tack("init", "--adapter", "claude");
  } finally {
    chmodSync(builtins, 0o755);
  }
});
