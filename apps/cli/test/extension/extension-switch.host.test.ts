import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { builtinWorld } from "#test/support/builtin-world.ts";
import { git } from "#test/support/git.ts";
import { Effect, Schema } from "effect";
import { DoctorReportSchema } from "../../src/domain/doctor/doctor-schema.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { mutateStateFixture, stateOptionsAt } from "#test/support/state-fixture.ts";

const decodeDoctor = Schema.decodeUnknownSync(DoctorReportSchema);
/** The skills switching docs links: its built-in skills and the guidance skill of its source. */
const docsSkills = ["tack-docs-guidance-tk", "use-tack-docs", "write-reader-figures"];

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
  // The mount lies in the folder named by the source's label.
  return { ...world, app, source, mount: join(app, ".tack/docs", "source", "handbook") };
};

it("unlinks only the extension's skills, and applies no other pending change", async () => {
  const { root, run, addSkill, link } = await builtinWorld("in-process");
  await run(["source", "add", addSkill("review"), "--apply"]);
  await run(["extension", "enable", "docs"]);
  await run(["sync", "--user", "--apply"]);
  await run(["pick", "include", "source:skill:review", "--user"]);
  const generated = join(root, "state", "generated", "user", "tack-docs-guidance-tk");
  expect(existsSync(generated)).toBe(true);
  const disabled = await run(["extension", "disable", "docs"]);
  expect(disabled.applied).toMatchObject({ changed: ["docs"] });
  for (const name of docsSkills) expect(existsSync(link(name)), name).toBe(false);
  // The folder of its guidance skill goes with its last link.
  expect(existsSync(generated)).toBe(false);
  expect(existsSync(link("review"))).toBe(false);
  // The user's resources skill was outdated by the pick already, so the user sync still owes it.
  expect((await run(["status", "--user"], 1)).diagnostics).toContainEqual(
    expect.objectContaining({ code: "generated-skill-stale" }),
  );
});

it("links only the extension's skills, and leaves doctor and status clean", async () => {
  const { run, addSkill, link } = await builtinWorld("in-process");
  await run(["sync", "--user", "--apply"]);
  const enabled = await run(["extension", "enable", "docs"]);
  expect(enabled.applied).toMatchObject({
    changed: ["docs"],
    linked: [".agents", ".claude", ".cursor"].flatMap((adapter) =>
      docsSkills.map((name) => link(name, adapter)),
    ),
  });
  expect(enabled.next).toEqual(["tack extension"]);
  await run(["doctor"]);
  await run(["status", "--user"]);

  await run(["source", "add", addSkill("review"), "--apply"]);
  await run(["pick", "include", "source:skill:review", "--user"]);
  expect((await run(["extension", "enable", "scripts"])).applied).toMatchObject({
    linked: expect.arrayContaining([link("author-tack-scripts")]),
  });
  expect(existsSync(link("review"))).toBe(false);
  const again = await run(["extension", "enable", "docs"]);
  expect(again.applied).toMatchObject({ changed: [] });
  expect(again.applied).not.toHaveProperty("linked");
});

it("reports a skill it cannot link, and links it when run again", async () => {
  const { home, run, link } = await builtinWorld("in-process");
  await run(["sync", "--user", "--apply"]);
  const folder = join(home, ".claude", "skills");
  locked.push(folder);
  chmodSync(folder, 0o555);
  const failed = await run(["extension", "enable", "docs"], 1);
  expect(failed).toMatchObject({
    classification: "partial",
    applied: { enabledExtensions: ["docs"], changed: ["docs"] },
    // The source's skills come first, then the guidance skill Tack generates for it.
    diagnostics: ["use-tack-docs", "write-reader-figures", "tack-docs-guidance-tk"].map((name) => ({
      code: "extension-skill-not-linked",
      details: { path: link(name, ".claude") },
    })),
  });
  expect(failed.next).toContain("tack extension enable docs");
  expect(existsSync(link("use-tack-docs"))).toBe(true);

  chmodSync(folder, 0o755);
  expect((await run(["extension", "enable", "docs"])).applied).toMatchObject({
    changed: [],
    linked: docsSkills.map((name) => link(name, ".claude")),
  });
  await run(["doctor"]);
});

it("names what is in the way of a skill, and leaves it", async () => {
  const { home, run, link } = await builtinWorld("in-process");
  // Claude Code's link is a folder of the operator's, and Cursor's folder of skills a file.
  mkdirSync(link("write-reader-figures", ".claude"), { recursive: true });
  // The guidance skill of the extension's source is the switch's too.
  mkdirSync(link("tack-docs-guidance-tk", ".claude"));
  // A core skill is not the switch's to report.
  mkdirSync(link("use-tack", ".claude"));
  mkdirSync(join(home, ".cursor"));
  writeFileSync(join(home, ".cursor", "skills"), "");
  const enabled = await run(["extension", "enable", "docs"], 1);
  const message = (path: string) =>
    enabled.diagnostics.find(({ details }) => JSON.stringify(details) === JSON.stringify({ path }))
      ?.message;
  expect(message(link("write-reader-figures", ".claude"))).toContain("is in the way");
  expect(message(link("tack-docs-guidance-tk", ".claude"))).toContain("is in the way");
  expect(message(join(home, ".cursor", "skills"))).toContain("the folder of an agent harness");
  expect(message(link("use-tack", ".claude"))).toBeUndefined();
  expect(existsSync(link("write-reader-figures"))).toBe(true);
});

it("unlinks its guidance skill that the user excluded since the last sync", async () => {
  const { run, link } = await builtinWorld("in-process");
  await run(["extension", "enable", "docs"]);
  expect(existsSync(link("tack-docs-guidance-tk"))).toBe(true);
  await run(["pick", "exclude", "generated:skill:tack-docs-guidance-tk", "--user"]);
  await run(["extension", "disable", "docs"]);
  for (const adapter of [".agents", ".claude", ".cursor"])
    expect(existsSync(link("tack-docs-guidance-tk", adapter)), adapter).toBe(false);
});

it.each([{ recorded: true }, { recorded: false }])(
  "keeps the user's exclude of its guidance skill while it is off, when another source is removed (sources recorded: $recorded)",
  async ({ recorded }) => {
    const { root, home, run, addSkill, link } = await builtinWorld("in-process");
    await run(["source", "add", addSkill("review"), "--apply"]);
    await run(["extension", "enable", "docs"]);
    await run(["sync", "--user", "--apply"]);
    await run(["pick", "exclude", "generated:skill:tack-docs-guidance-tk", "--user"]);
    await run(["extension", "disable", "docs"]);
    // A state written before Tack recorded the source of each guidance skill names none.
    if (recorded === false)
      await Effect.runPromise(
        mutateStateFixture(
          stateOptionsAt(join(root, "state"), home),
          ({ format, data: { guidanceOwners: _owners, ...data } }) => ({ format, data }),
        ).pipe(Effect.provide(LiveTestLayer)),
      );
    const exclude = {
      address: {
        kind: "skill",
        name: "tack-docs-guidance-tk",
        sourceRegistrationId: expect.any(String),
      },
      decision: "exclude",
    };
    const preview = await run(["source", "remove", "source"]);
    expect(preview.plan).toMatchObject({ picks: [] });
    expect(preview.plan).not.toHaveProperty("excludesKept");
    await run(["source", "remove", "source", "--apply"]);
    expect((await run(["pick", "--user"])).result).toMatchObject({ choices: [exclude] });
    // The core's guidance skill is a built-in source's, recorded or not.
    expect(existsSync(link("tack-guidance-tk"))).toBe(true);
  },
);

it("switches several extensions together, or none when one cannot be", async () => {
  const { home, run, link } = await builtinWorld("in-process");
  await run(["extension", "enable", "scripts"]);
  expect((await run(["extension", "enable", "scripts", "docs", "docs"])).applied).toMatchObject({
    extensions: ["docs", "scripts"],
    changed: ["docs"],
    enabledExtensions: ["docs", "scripts"],
  });
  const folder = join(home, ".cursor", "skills");
  locked.push(folder);
  chmodSync(folder, 0o555);
  const refused = await run(["extension", "disable", "docs", "scripts"], 1);
  expect(refused.applied).toMatchObject({ changed: [], enabledExtensions: ["docs", "scripts"] });
  expect(refused.next).toContain("tack extension disable docs scripts");
  chmodSync(folder, 0o755);
  expect((await run(["extension", "disable", "docs", "scripts"])).applied).toMatchObject({
    changed: ["docs", "scripts"],
    enabledExtensions: [],
  });
  for (const name of [...docsSkills, "author-tack-scripts", "tack-scripts-guidance-tk"])
    expect(existsSync(link(name, ".cursor")), name).toBe(false);
  expect((await run(["extension", "enable"], 2)).diagnostics).toMatchObject([
    { code: "missing-argument" },
  ]);
});

it("replaces the link of a skill that is gone from its source", async () => {
  const { run, addSkill, link } = await builtinWorld("in-process");
  const source = addSkill("use-tack-docs");
  await run(["source", "add", source, "--apply"]);
  await run(["pick", "include", "source:skill:use-tack-docs", "--user"]);
  await run(["sync", "--user", "--apply"]);
  expect(realpathSync(link("use-tack-docs"))).toBe(join(source, "skills", "use-tack-docs"));
  // The source no longer holds the name, which switching docs on would refuse, but its link stays.
  rmSync(join(source, "skills", "use-tack-docs"), { recursive: true });
  await run(["extension", "enable", "docs"]);
  expect(realpathSync(link("use-tack-docs"))).not.toContain(source);
});

it("reports a link of its skills that was changed outside Tack", async () => {
  const { run, link } = await builtinWorld("in-process");
  await run(["extension", "enable", "docs"]);
  rmSync(link("use-tack-docs"));
  mkdirSync(link("use-tack-docs"));
  expect(await run(["extension", "enable", "docs"], 1)).toMatchObject({
    applied: { changed: [], enabledExtensions: ["docs"] },
    diagnostics: [{ code: "extension-skill-not-linked", details: { path: link("use-tack-docs") } }],
  });
});

it("removes its skills and nothing else on a machine that never synced", async () => {
  const { run, link } = await builtinWorld("in-process");
  await run(["extension", "enable", "scripts"]);
  expect((await run(["extension", "disable", "scripts"])).applied).toMatchObject({
    changed: ["scripts"],
  });
  expect(existsSync(link("use-tack"))).toBe(false);
  for (const name of ["tack-guidance-tk", "tack-user-resources"])
    expect(existsSync(link(name)), name).toBe(false);
});

/**
 * A home with a fixed user profile of the skill `member`, and what links it: a run of `tack` with
 * the home spelled as `linked` says, and the link of a skill in that spelling.
 */
const profiledHome = async (
  linked: boolean,
  member: string,
  before: ReadonlyArray<ReadonlyArray<string>>,
) => {
  const { addSkill, runIn, home: real } = await builtinWorld("in-process");
  const home = linked ? `${real}-link` : real;
  if (linked) symlinkSync(real, home);
  // A user profile takes a state directory inside the home it applies to.
  const run = (args: ReadonlyArray<string>, exitCode = 0) =>
    runIn({ home, state: join(home, "state") }, args, exitCode);
  const source = addSkill(member);
  appendFileSync(join(source, "tack.yaml"), "profiles:\n  - name: team\n    path: team.yaml\n");
  writeFileSync(
    join(source, "team.yaml"),
    `version: 1\nname: team\nmembers: [source:skill:${member}]\n`,
  );
  await run(["state", "init"]);
  await run(["adapter", "enable", "claude", "--apply"]);
  await run(["source", "add", source, "--apply"]);
  for (const args of before) await run(args);
  await run(["profile", "apply", "source:team", "--user", "--target-home", home, "--apply"]);
  return {
    run,
    runIn: (elsewhere: string, args: ReadonlyArray<string>) =>
      runIn({ home: elsewhere, state: join(home, "state") }, args),
    link: (name: string) => join(home, ".claude", "skills", name),
    statePath: join(home, "state", "state.json"),
    // The user sync links a guidance skill at the home the profile targets: its real path.
    profileLink: (name: string) => join(real, ".claude", "skills", name),
  };
};

/** Each extension, its built-in skills, and the guidance skill of its source. */
const switched = [
  {
    id: "docs",
    builtins: ["use-tack-docs", "write-reader-figures"],
    guidance: "tack-docs-guidance-tk",
  },
  { id: "scripts", builtins: ["author-tack-scripts"], guidance: "tack-scripts-guidance-tk" },
];

it.each(
  switched.flatMap((extension) =>
    [false, true].map((linked) => ({ ...extension, linked, home: linked ? "linked" : "real" })),
  ),
)(
  "links and unlinks the skills of $id under a fixed user profile in a $home home",
  async ({ id, builtins, guidance, linked }) => {
    const { run, link, profileLink } = await profiledHome(linked, "review", [
      ["extension", "enable", id],
    ]);
    const paths = [...builtins.map(link), profileLink(guidance)].sort();
    // A core skill stays the profile's rule: no switch brings a removed one back.
    rmSync(link("use-tack"));
    const disable = ["extension", "disable", id];
    expect((await run(disable)).applied).toMatchObject({ changed: [id], unlinked: paths });
    for (const path of paths) expect(existsSync(path), path).toBe(false);

    const enable = ["extension", "enable", id];
    expect((await run(enable)).applied).toMatchObject({ changed: [id], linked: paths });
    expect((await run(enable)).applied).not.toHaveProperty("linked");
    await run(["sync", "--user", "--apply"]);
    for (const path of paths) expect(existsSync(path), path).toBe(true);

    expect((await run(disable)).applied).toMatchObject({ changed: [id], unlinked: paths });
    for (const path of paths) expect(existsSync(path), path).toBe(false);
    expect(existsSync(link("review"))).toBe(true);
    expect(existsSync(link("use-tack"))).toBe(false);
  },
);

it.each(switched)(
  "links the skills of $id first switched on under a fixed user profile",
  async ({ id, builtins, guidance }) => {
    const { run, link } = await profiledHome(false, "review", []);
    expect((await run(["extension", "enable", id])).applied).toMatchObject({
      linked: [...builtins, guidance].sort().map(link),
    });
  },
);

it("lists the built-in skills a fixed user profile leaves linked in the user's resources skill", async () => {
  const { run, link } = await profiledHome(false, "review", []);
  await run(["sync", "--user", "--apply"]);
  const resources = () => readFileSync(join(link("tack-user-resources"), "SKILL.md"), "utf8");
  expect(resources()).toContain("## tack\n");
  expect(resources()).toContain("- Guidance: load the `tack-guidance-tk` skill");
  expect(resources()).toContain("- `use-tack` (skill)");
  expect(resources()).toContain("- `review` (skill)");

  await run(["extension", "enable", "docs"]);
  expect(resources()).toContain("- `use-tack-docs` (skill)");
});

it("leaves the links of another home under a fixed user profile", async () => {
  const { runIn, link } = await profiledHome(false, "review", [["extension", "enable", "docs"]]);
  const elsewhere = dirname(dirname(dirname(dirname(link("review")))));
  const disabled = await runIn(elsewhere, ["extension", "disable", "docs"]);
  expect(disabled.applied).not.toHaveProperty("unlinked");
  for (const name of docsSkills) expect(existsSync(link(name)), name).toBe(true);
});

it.each(switched)(
  "refuses to switch $id on while a registered source's skill holds the name of one of its skills, writing nothing",
  async ({ id, builtins: [name = ""] }) => {
    const { run, link, statePath } = await profiledHome(false, name, []);
    const target = realpathSync(link(name));
    const before = readFileSync(statePath, "utf8");
    expect(await run(["extension", "enable", id], 2)).toMatchObject({
      classification: "invalid-configuration",
      diagnostics: [
        {
          code: "resource-name-taken",
          severity: "error",
          message: expect.stringMatching(
            new RegExp(
              // The fix names only the registered source's skill: a built-in one cannot be renamed.
              `^The skill ${name} of the built-in source tack-[a-z]+ at .+ has the name of the skill ${name} of the source source at (.+)\\. Each skill or agent name is unique across Tack's sources and the skills Tack generates\\. Rename the skill ${name} of the source source at \\1: its folder and the name in its SKILL\\.md\\.$`,
            ),
          ),
        },
      ],
    });
    expect(readFileSync(statePath, "utf8")).toBe(before);
    expect(realpathSync(link(name))).toBe(target);
  },
);

it("stays on when a skill cannot be unlinked, and unlinks it when run again", async () => {
  const { home, run, link } = await builtinWorld("in-process");
  await run(["extension", "enable", "docs"]);
  const folder = join(home, ".claude", "skills");
  locked.push(folder);
  chmodSync(folder, 0o555);
  const refused = await run(["extension", "disable", "docs"], 1);
  expect(refused).toMatchObject({
    classification: "partial",
    applied: { changed: [], enabledExtensions: ["docs"] },
    diagnostics: docsSkills.map((name) => ({
      code: "extension-skill-not-unlinked",
      details: { path: link(name, ".claude") },
    })),
  });
  expect(refused.next).toContain("tack extension disable docs");
  expect(existsSync(link("use-tack-docs", ".claude"))).toBe(true);

  chmodSync(folder, 0o755);
  expect((await run(["extension", "disable", "docs"])).applied).toMatchObject({
    changed: ["docs"],
    enabledExtensions: [],
  });
  for (const name of docsSkills)
    for (const adapter of [".claude", ".agents", ".cursor"])
      expect(existsSync(link(name, adapter)), name).toBe(false);
});

it("names the mounts it keeps, and leaves the project's status as it was, off and on again", async () => {
  const { run, text, mount } = await mountedWorld();
  await run(["status", "--project", "app"]);
  const disabled = await run(["extension", "disable", "docs"]);
  expect(disabled.applied).toMatchObject({ kept: [mount] });
  expect(disabled.applied).not.toHaveProperty("projects");
  expect(existsSync(mount)).toBe(true);
  expect((await run(["status", "--project", "app"])).result).toMatchObject({
    keptMounts: [{ destinationPath: mount, owner: "docs", projectName: "app", state: "linked" }],
  });
  expect((await run(["status", "--user"])).result).not.toHaveProperty("keptMounts");
  const { stdout } = await text(["status", "--details", "--project", "app"]);
  expect(stdout).toMatch(/^For \.gitignore in project app\n(?:.*\n)*\/\.tack\/$/m);

  expect((await run(["extension", "enable", "docs"])).applied).not.toHaveProperty("projects");
  await run(["status", "--project", "app"]);
});

it("counts and sorts the kept mounts while docs is off", async () => {
  const { run, source, mount } = await mountedWorld();
  mkdirSync(join(source, "guide"));
  writeFileSync(join(source, "guide", "index.md"), "# Guide\n");
  appendFileSync(join(source, "tack.yaml"), "  - name: guide\n    path: guide\n");
  await run(["docs", "attach", "guide", "--project", "app"]);
  await run(["sync", "--all", "--apply"]);
  await run(["extension", "disable", "docs"]);
  const guide = join(dirname(mount), "guide");
  rmSync(mount);
  rmSync(guide);
  expect((await run(["status", "--project", "app"])).result).toMatchObject({
    keptMounts: [{ destinationPath: guide }, { destinationPath: mount }],
  });
  expect((await run(["doctor"], 1)).result).toMatchObject({
    checks: expect.arrayContaining([
      expect.objectContaining({
        id: "links",
        message: "2 kept mounts of an extension that is off are gone or changed.",
      }),
    ]),
  });
});

it.each([
  ["absent", (mount: string) => rmSync(mount)],
  [
    "changed",
    (mount: string) => {
      rmSync(mount);
      mkdirSync(mount);
    },
  ],
] as const)("doctor fails a kept mount that is %s while docs is off", async (state, change) => {
  const { run, mount } = await mountedWorld();
  const links = async (exitCode: number) =>
    decodeDoctor((await run(["doctor"], exitCode)).result).checks.find(({ id }) => id === "links");
  await run(["extension", "disable", "docs"]);
  expect(await links(0)).toMatchObject({
    outcome: "ok",
    message: expect.stringContaining("1 kept mount"),
  });
  change(mount);
  expect(await links(1)).toMatchObject({
    outcome: "failed",
    message: "1 kept mount of an extension that is off is gone or changed.",
    subjects: ["app"],
    next: expect.arrayContaining(["extension", "enable", "docs"]),
  });
  expect((await run(["status", "--project", "app"])).result).toMatchObject({
    keptMounts: [{ destinationPath: mount, state }],
  });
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
  // The project links the source only through its docs mount, so its guidance skill goes with docs.
  const { run } = await mountedWorld(
    "guidance:\n  - when: Always.\n    body: Branch first.\nskills: []\n",
  );
  const disabled = await run(["extension", "disable", "docs"]);
  expect(disabled.applied).toMatchObject({ projects: ["app"] });
  expect(disabled.next).toContain("tack sync --project app");
});

it("names the guidance links switching docs off leaves in a project, beside the mounts it keeps", async () => {
  const { run, text, app } = await mountedWorld(
    "guidance:\n  - when: Always.\n    body: Branch first.\nskills: []\n",
  );
  const guidance = join(app, ".agents", "skills", "source-guidance-tk");
  expect(existsSync(guidance)).toBe(true);
  const { stdout } = await text(["extension", "disable", "docs"]);
  expect(stdout).toMatch(
    /^Linked until the project's sync\n {2}app: source-guidance-tk \(\d+ links?\)$/m,
  );
  expect(stdout).toContain("Kept");
  expect(stdout).toMatch(/^Next\n(?:.*\n)*.*tack sync --project app$/m);
  expect(existsSync(guidance)).toBe(true);

  // The JSON names them as well, and a project that already let them go gets none.
  await run(["extension", "enable", "docs"]);
  await run(["sync", "--project", "app", "--apply"]);
  const disabled = await run(["extension", "disable", "docs"]);
  expect(disabled.applied).toMatchObject({
    guidanceLeft: [{ project: "app", skills: ["source-guidance-tk"], links: expect.any(Number) }],
  });
  await run(["sync", "--project", "app", "--apply"]);
  await run(["extension", "enable", "docs"]);
  await run(["sync", "--project", "app", "--apply"]);
  await run(["pick", "exclude", "generated:skill:source-guidance-tk", "--project", "app"]);
  await run(["sync", "--project", "app", "--apply"]);
  expect((await run(["extension", "disable", "docs"])).applied).not.toHaveProperty("guidanceLeft");
});

it("names no guidance links left in a project whose sync could not link them past its own folders", async () => {
  const { run, app } = await mountedWorld(
    "guidance:\n  - when: Always.\n    body: Branch first.\nskills: []\n",
  );
  await run(["extension", "disable", "docs"]);
  await run(["sync", "--project", "app", "--apply"]);
  // A folder of the user's own in each skills folder of the project, where the guidance would go.
  const folders = [".agents", ".claude", ".cursor"].map((adapter) =>
    join(app, adapter, "skills", "source-guidance-tk"),
  );
  for (const folder of folders) mkdirSync(folder, { recursive: true });
  await run(["extension", "enable", "docs"]);
  await run(["sync", "--project", "app", "--apply"], 1);
  const disabled = await run(["extension", "disable", "docs"]);
  expect(disabled.applied).toMatchObject({ changed: ["docs"] });
  expect(disabled.applied).not.toHaveProperty("guidanceLeft");
  for (const folder of folders) expect(readdirSync(folder)).toEqual([]);
});

it("removes the guidance skill a docs-only source dropped on a sync of that source, and keeps its mount", async () => {
  const { run, app, home, root, source, mount } = await mountedWorld(
    "guidance:\n  - when: Always.\n    body: Branch first.\nskills: []\n",
  );
  const guidance = join(app, ".agents", "skills", "source-guidance-tk");
  const folder = join(root, "state", "generated", "projects", "app", "source-guidance-tk");
  expect(existsSync(guidance)).toBe(true);
  const userSkills = () => readdirSync(join(home, ".agents", "skills")).sort();
  const before = userSkills();
  writeFileSync(
    join(source, "tack.yaml"),
    "version: 1\nname: source\nskills: []\ndocs:\n  - name: handbook\n    path: handbook\n",
  );
  await run(["sync", "--project", "app", "--source", "source", "--apply"]);
  expect(existsSync(guidance)).toBe(false);
  expect(existsSync(folder)).toBe(false);
  expect(existsSync(mount)).toBe(true);
  expect(userSkills()).toEqual(before);
});

it("names the full project sync when switching docs on or attaching docs gives a project a guidance skill", async () => {
  const { run, source } = await mountedWorld(
    "guidance:\n  - when: Always.\n    body: Branch first.\nskills: []\n",
  );
  await run(["extension", "disable", "docs"]);
  await run(["sync", "--project", "app", "--apply"]);
  const enabled = await run(["extension", "enable", "docs"]);
  expect(enabled.applied).toMatchObject({ projects: ["app"] });
  expect(enabled.next).toContain("tack sync --project app");

  await run(["sync", "--project", "app", "--apply"]);
  await run(["docs", "detach", "handbook", "--project", "app"]);
  await run(["sync", "--project", "app", "--apply"]);
  expect(source).toBeDefined();
  const attached = await run(["docs", "attach", "handbook", "--project", "app"]);
  expect(attached.next).toContain("tack sync --project app");
});
