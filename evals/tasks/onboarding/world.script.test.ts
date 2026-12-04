import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { runTack } from "@tackup/cli/test/tack-process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { record } from "../../src/plan.ts";
import { scriptResult } from "../fixture-script.ts";

const checkout = fileURLToPath(new URL("../../..", import.meta.url));
let root = "";
/** Runs Tack as the operator of a throwaway machine with this checkout registered. */
const tack = (args: ReadonlyArray<string>, home = join(root, "operator")) =>
  runTack(args, { cwd: root, home, state: join(home, ".tack") });
const build = async (into: string, ...words: ReadonlyArray<string>) => {
  const { stdout } = await tack([
    "--json",
    "script",
    "run",
    "onboarding-world",
    "--user",
    "--",
    "--into",
    into,
    ...words,
  ]);
  return stdout;
};
const outcome = async (into: string) =>
  record(record(JSON.parse(await build(into)))["result"])["outcome"];
const files = async (folder: string) =>
  (await readdir(folder, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)))
    .filter((path) => path.startsWith("code/app/.git/") === false)
    .sort();

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "tack-onboarding-world-")));
  await mkdir(join(root, "operator"));
  for (const args of [
    ["state", "init"],
    ["extension", "enable", "scripts"],
    ["source", "add", checkout, "--apply"],
  ]) {
    const { exitCode, stdout } = await tack(args);
    expect(exitCode, stdout).toBe(0);
  }
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("the onboarding-world script", () => {
  it("builds a home with agent folders, skills, a retired skill and a Git project", async () => {
    const into = join(root, "world");
    const home = join(into, "home");
    const project = join(home, "code/app");
    const result = scriptResult(await build(into));

    expect(await readdir(into)).toEqual(["home"]);
    expect(await files(home)).toEqual([
      ".claude/settings.json",
      ".codex/config.toml",
      "agent-kit/skills/_archive/commit-style/SKILL.md",
      "agent-kit/skills/release-notes/SKILL.md",
      "agent-kit/skills/review-changes/SKILL.md",
      "code/app/README.md",
    ]);
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", project, ...args], { encoding: "utf8" }).trim();
    expect(git("status", "--porcelain", "--branch")).toBe("## main");
    expect(git("remote")).toBe("");
    expect(result).toEqual({
      home,
      skills: join(home, "agent-kit/skills"),
      project,
      commit: git("rev-parse", "HEAD"),
    });
  });

  it("builds a world Tack onboards: both agents detected, the retired skill excludable", async () => {
    const into = join(root, "onboarded");
    await build(into);
    const home = join(into, "home");
    const init = await tack(["init"], home);
    const source = await tack(
      [
        "source",
        "add",
        join(home, "agent-kit"),
        "--config",
        '{"version":1,"name":"agent-kit","skills":[{"path":"skills","exclude":["**/_*/**"]}]}',
        "--apply",
      ],
      home,
    );
    const catalog = await tack(["catalog", "--kind", "skill"], home);

    expect(init).toMatchObject({ exitCode: 0, stderr: "" });
    expect(await readdir(join(home, ".claude/skills"))).toContain("use-tack");
    expect(await readdir(join(home, ".agents/skills"))).toContain("use-tack");
    expect(source).toMatchObject({ exitCode: 0, stderr: "" });
    expect(catalog.stdout).toContain("release-notes");
    expect(catalog.stdout).toContain("review-changes");
    expect(catalog.stdout).not.toContain("commit-style");
  });

  it.each([
    [
      "kit",
      [
        ".claude/settings.json",
        ".codex/config.toml",
        "agent-kit/skills/release-notes/SKILL.md",
        "agent-kit/skills/review-changes/SKILL.md",
        "code/app/README.md",
      ],
      "agent-kit/skills",
    ],
    [
      "hand-made",
      [
        ".claude/settings.json",
        ".claude/skills/my-notes/SKILL.md",
        ".codex/config.toml",
        "agent-kit/skills/release-notes/SKILL.md",
        "agent-kit/skills/review-changes/SKILL.md",
        "code/app/.claude/skills/review-changes/SKILL.md",
        "code/app/README.md",
      ],
      "agent-kit/skills",
    ],
    [
      "flat",
      [
        ".claude/settings.json",
        ".codex/config.toml",
        "code/app/README.md",
        "skills/commands/summarize-branch.md",
        "skills/debug-flaky-test/SKILL.md",
        "skills/pr-review/SKILL.md",
        "skills/write-changelog/SKILL.md",
      ],
      "skills",
    ],
    [
      "team",
      [
        ".claude/settings.json",
        ".codex/config.toml",
        ".cursor/mcp.json",
        "agent-kit/skills/release-notes/SKILL.md",
        "agent-kit/skills/review-changes/SKILL.md",
        "code/api/README.md",
        "code/app/README.md",
        "code/team-skills/context/conventions.md",
        "code/team-skills/skills/api-style/SKILL.md",
        "code/team-skills/skills/release-checklist/SKILL.md",
      ],
      "agent-kit/skills",
    ],
  ])(
    "builds the %s layout, every repository committed and clean",
    async (layout, expected, skills) => {
      const into = join(root, `layout-${layout}`);
      const home = join(into, "home");
      const result = scriptResult(await build(into, "--layout", layout));
      const repositories = expected
        .filter((path) => path.startsWith("code/"))
        .map((path) => path.split("/").slice(0, 2).join("/"))
        .filter((path, index, all) => all.indexOf(path) === index);

      expect(
        (await files(home)).filter((path) => /^code\/[^/]+\/\.git\//.test(path) === false),
      ).toEqual(expected);
      expect(result).toMatchObject({
        home,
        skills: join(home, skills),
        project: join(home, "code/app"),
      });
      for (const repository of repositories)
        expect(
          execFileSync("git", ["-C", join(home, repository), "status", "--porcelain", "--branch"], {
            encoding: "utf8",
          }).trim(),
        ).toBe("## main");
    },
  );

  it("builds the same commit wherever it runs", async () => {
    const first = scriptResult(await build(join(root, "first")));
    const second = scriptResult(await build(join(root, "second")));

    expect(first["commit"]).toMatch(/^[a-f0-9]{40}$/);
    expect(second["commit"]).toBe(first["commit"]);
  });

  it("refuses a home that holds something and leaves it alone", async () => {
    const home = join(root, "taken/home");
    await mkdir(home, { recursive: true });
    await writeFile(join(home, "notes.md"), "mine\n");

    expect(await outcome(join(root, "taken"))).toMatchObject({ code: "expected_failure" });
    expect(await readdir(home)).toEqual(["notes.md"]);
    expect(await readFile(join(home, "notes.md"), "utf8")).toBe("mine\n");
  });

  it("refuses a relative path", async () => {
    expect(await outcome("world-here")).toMatchObject({ code: "expected_failure" });
    expect(await readdir(join(root, "operator"))).not.toContain("world-here");
  });
});
