import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { collectSkills, linkSkills, unlinkSkills } from "./links.ts";

const roots: Array<string> = [];
afterEach(() => {
  roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true }));
});

/** A source with these skill folders, and an agent folder that does not exist yet. */
const world = (...folders: ReadonlyArray<string>) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "tack-skill-links-")));
  roots.push(root);
  const source = join(root, "source");
  mkdirSync(source);
  folders.forEach((folder) => {
    mkdirSync(join(source, folder), { recursive: true });
    writeFileSync(join(source, folder, "SKILL.md"), "");
  });
  return { root, source, agent: join(root, "agent/skills") };
};

describe("collectSkills", () => {
  it("finds skills at any depth, sorted, and leaves hidden folders out", () => {
    const { source } = world("tack/b-skill", "a-skill", ".hidden/c-skill");
    expect(collectSkills(source).map(({ name }) => name)).toEqual(["a-skill", "b-skill"]);
  });

  it("refuses two skills with one name, and a source that is missing", () => {
    const { source } = world("one/same", "two/same");
    expect(() => collectSkills(source)).toThrow('Duplicate skill name "same"');
    expect(() => collectSkills(join(source, "absent"))).toThrow("Missing skill source");
  });
});

describe("linkSkills", () => {
  it("creates links, skips what is right and points a stale link at the source again", () => {
    const { root, source, agent } = world("a-skill", "b-skill");
    const skills = collectSkills(source);
    expect(linkSkills(agent, source, skills)).toMatchObject({ created: 2, skipped: 0 });
    rmSync(join(agent, "b-skill"));
    symlinkSync(root, join(agent, "b-skill"));

    expect(linkSkills(agent, source, skills)).toEqual({
      created: 0,
      updated: 1,
      skipped: 1,
      pruned: 0,
    });
    expect(realpathSync(join(agent, "b-skill"))).toBe(join(source, "b-skill"));
  });

  it("removes the link of a skill that is gone and leaves foreign links and files", () => {
    const { root, source, agent } = world("a-skill", "old-skill");
    linkSkills(agent, source, collectSkills(source));
    symlinkSync(root, join(agent, "foreign"));
    writeFileSync(join(agent, "notes.md"), "");
    rmSync(join(source, "old-skill"), { recursive: true });

    expect(linkSkills(agent, source, collectSkills(source))).toMatchObject({
      pruned: 1,
      skipped: 1,
    });
    expect(existsSync(join(agent, "foreign"))).toBe(true);
    expect(existsSync(join(agent, "notes.md"))).toBe(true);
  });

  it("refuses to replace a folder a person made, and an agent folder that is a file", () => {
    const { source, agent, root } = world("a-skill");
    mkdirSync(join(agent, "a-skill"), { recursive: true });
    expect(() => linkSkills(agent, source, collectSkills(source))).toThrow(
      "Refusing to replace non-symlink",
    );
    writeFileSync(join(root, "file"), "");
    expect(() => linkSkills(join(root, "file"), source, [])).toThrow("Expected a directory");
  });

  it("replaces a symlink where the agent folder must be", () => {
    const { source, agent, root } = world("a-skill");
    mkdirSync(join(root, "agent"));
    symlinkSync(source, agent);
    linkSkills(agent, source, collectSkills(source));
    expect(lstatSync(agent).isDirectory()).toBe(true);
    expect(existsSync(join(source, "a-skill/a-skill"))).toBe(false);
  });
});

describe("unlinkSkills", () => {
  it("removes only the links into the source", () => {
    const { root, source, agent } = world("a-skill");
    linkSkills(agent, source, collectSkills(source));
    symlinkSync(root, join(agent, "foreign"));
    expect(unlinkSkills(agent, source)).toBe(1);
    expect(existsSync(join(agent, "foreign"))).toBe(true);
    expect(unlinkSkills(join(root, "absent"), source)).toBe(0);
  });
});
