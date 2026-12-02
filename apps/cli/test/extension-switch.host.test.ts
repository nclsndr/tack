import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { builtinWorld } from "#test/support/builtin-world.ts";
import { git } from "#test/support/git.ts";

const docsSkills = ["use-tack-docs", "write-reader-figures"];

/** Folders a test made read-only, which its cleanup must write again. */
const locked: Array<string> = [];
afterEach(() => {
  for (const folder of locked.splice(0)) chmodSync(folder, 0o755);
});

/** A world whose project `app` mounts the docs `handbook`, with docs on and every target synced. */
const mountedWorld = async (declared = "skills:\n  - path: skills\n") => {
  const world = await builtinWorld("in-process");
  const { root, run } = world;
  const source = world.addSkill("review");
  mkdirSync(join(source, "handbook"));
  writeFileSync(join(source, "handbook", "index.md"), "# Handbook\n");
  writeFileSync(
    join(source, "tack.yaml"),
    `version: 1\nname: source\n${declared}docs:\n  - name: handbook\n    path: handbook\n`,
  );
  const app = join(root, "app");
  mkdirSync(app);
  await git(app, ["init", "-q"]);
  await run(["source", "add", source, "--apply"]);
  await run(["project", "add", "app", "--repository-cwd", app, "--apply"]);
  await run(["extension", "enable", "docs"]);
  await run(["docs", "attach", "handbook", "--project", "app"]);
  await run(["sync", "--all", "--apply"]);
  // The mount lies in a folder named by the source's registration ID, the only one there.
  const [folder = ""] = readdirSync(join(app, ".tack/docs")).filter((name) =>
    /^[0-9a-f-]{36}$/.test(name),
  );
  return { ...world, app, mount: join(app, ".tack/docs", folder, "handbook") };
};

it("unlinks only the extension's skills, and applies no other pending change", async () => {
  const { run, addSkill, link } = await builtinWorld("in-process");
  await run(["source", "add", addSkill("review"), "--apply"]);
  await run(["extension", "enable", "docs"]);
  await run(["sync", "--user", "--apply"]);
  await run(["pick", "include", "review", "--user"]);
  const disabled = await run(["extension", "disable", "docs"]);
  expect(disabled.applied).toMatchObject({ changed: true });
  for (const name of docsSkills) expect(existsSync(link(name)), name).toBe(false);
  expect(existsSync(link("review"))).toBe(false);
  // The user's sources skill was outdated by the pick already, so the user sync still owes it.
  expect((await run(["status", "--user"], 1)).diagnostics).toContainEqual(
    expect.objectContaining({ code: "sources-skill-stale" }),
  );
});

it("links nothing when it switches off an extension whose skills were never linked", async () => {
  const { run, link } = await builtinWorld("in-process");
  await run(["extension", "enable", "scripts"]);
  expect((await run(["extension", "disable", "scripts"])).applied).toMatchObject({ changed: true });
  expect(existsSync(link("use-tack"))).toBe(false);
  expect(existsSync(link("tack-user-sources"))).toBe(false);
});

it("stays on when a skill cannot be unlinked, and unlinks it when run again", async () => {
  const { home, run, link } = await builtinWorld("in-process");
  await run(["extension", "enable", "docs"]);
  await run(["sync", "--user", "--apply"]);
  const folder = join(home, ".claude", "skills");
  locked.push(folder);
  chmodSync(folder, 0o555);
  const refused = await run(["extension", "disable", "docs"], 1);
  expect(refused).toMatchObject({
    classification: "partial",
    applied: { enabled: true, changed: false, enabledExtensions: ["docs"] },
    diagnostics: docsSkills.map((name) => ({
      code: "extension-skill-not-unlinked",
      details: { path: link(name, ".claude") },
    })),
  });
  expect(refused.next).toContain("tack extension disable docs");
  expect(existsSync(link("use-tack-docs", ".claude"))).toBe(true);

  chmodSync(folder, 0o755);
  expect((await run(["extension", "disable", "docs"])).applied).toMatchObject({
    enabled: false,
    changed: true,
  });
  for (const name of docsSkills)
    for (const adapter of [".claude", ".agents", ".cursor"])
      expect(existsSync(link(name, adapter)), name).toBe(false);
});

it("names the mounts it keeps, and leaves the project's status as it was, off and on again", async () => {
  const { run, mount } = await mountedWorld();
  await run(["status", "--project", "app"]);
  const disabled = await run(["extension", "disable", "docs"]);
  expect(disabled.applied).toMatchObject({ kept: [mount] });
  expect(disabled.applied).not.toHaveProperty("projects");
  expect(existsSync(mount)).toBe(true);
  await run(["status", "--project", "app"]);

  expect((await run(["extension", "enable", "docs"])).applied).not.toHaveProperty("projects");
  await run(["status", "--project", "app"]);
});

it("names the project sync when switching docs on leaves a mount to make", async () => {
  const { run, mount } = await mountedWorld();
  await run(["extension", "disable", "docs"]);
  rmSync(mount);
  const enabled = await run(["extension", "enable", "docs"]);
  expect(enabled.applied).toMatchObject({ projects: ["app"] });
  expect(enabled.next).toContain("tack sync --project app");
});

it("names the project sync when a project links nothing of its sources but docs", async () => {
  const { run } = await mountedWorld("skills: []\n");
  const disabled = await run(["extension", "disable", "docs"]);
  expect(disabled.applied).toMatchObject({ projects: ["app"] });
  expect(disabled.next).toContain("tack sync --project app");
});
