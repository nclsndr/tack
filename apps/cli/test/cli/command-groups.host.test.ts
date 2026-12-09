import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cp, mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Effect, Schema } from "effect";
import { runTackInProcess } from "#test/support/host-runner.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";

/**
 * The checks under their command groups, and the one target grammar: a path is spelled like a
 * path, a registration ID names that registration, and any other word is a reference to a source
 * label, or `label:name` to what a source holds.
 */
let root = "";
let work = "";
let home = "";
let state = "";
let tools = "";
let helpers = "";
let toolsId = "";

const files: Record<string, string> = {
  "sources/long-folder/team-tools/tack.yaml":
    "version: 1\nname: tools\nskills:\n  - path: skills\nprofiles:\n  - name: ci\n    path: profiles/ci.yaml\n",
  "sources/long-folder/team-tools/skills/review/SKILL.md":
    "---\nname: review\ndescription: Use when reviewing a change.\n---\n\n# Review\n",
  "sources/long-folder/team-tools/profiles/ci.yaml":
    "version: 1\nname: ci\ndepends-on: [helpers]\nmembers:\n  - review\n  - {kind: agent, name: audit, source: helpers}\n",
  "sources/helpers/tack.yaml": "version: 1\nname: helpers\nagents:\n  - path: agents\n",
  "sources/helpers/agents/audit.md":
    "---\nname: audit\ndescription: Audits a change.\n---\n\nAudit the change.\n",
  "drafts/tack.yaml": "version: 1\nname: drafts\nskills:\n  - path: skills\n",
  "drafts/skills/plan/SKILL.md":
    "---\nname: plan\ndescription: Use when planning a change.\n---\n\n# Plan\n",
};

/** What the test reads of `tack source --json`: each source's label and registration ID. */
const ListedSources = Schema.Struct({
  sources: Schema.Array(
    Schema.Struct({
      label: Schema.optionalKey(Schema.String),
      registration: Schema.Struct({ id: Schema.String }),
    }),
  ),
});

/** Runs tack in the work folder, with the lab's home and its explicit state directory. */
const tack = (args: ReadonlyArray<string>, options: { readonly stateDir?: string } = {}) =>
  Effect.runPromise(
    runTackInProcess([...args, "--state-dir", options.stateDir ?? state], { cwd: work, home }),
  );

const json = async (args: ReadonlyArray<string>, options: { readonly stateDir?: string } = {}) => {
  const run = await tack(["--json", ...args], options);
  return { exitCode: run.exitCode, envelope: decodeEnvelope(run.stdout) };
};

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "tack-command-groups-")));
  work = join(root, "work");
  home = join(root, "home");
  state = join(root, "state");
  tools = join(work, "sources/long-folder/team-tools");
  helpers = join(work, "sources/helpers");
  await mkdir(home, { recursive: true });
  for (const [file, text] of Object.entries(files)) {
    await mkdir(dirname(join(work, file)), { recursive: true });
    await writeFile(join(work, file), text);
  }
  expect((await json(["state", "init"])).exitCode).toBe(0);
  for (const folder of [tools, helpers]) {
    const added = await json(["source", "add", folder, "--apply"]);
    expect(added.exitCode, JSON.stringify(added.envelope.diagnostics)).toBe(0);
  }
  const listed = await json(["source"]);
  const { sources } = Schema.decodeUnknownSync(ListedSources)(listed.envelope.result);
  toolsId = sources.find((source) => source.label === "tools")?.registration.id ?? "";
});

afterAll(async () => {
  if (root !== "") await rm(root, { recursive: true, force: true });
});

describe("source check", () => {
  it("checks a registered source named by its label, with its profiles and their companions", async () => {
    const { exitCode, envelope } = await json(["source", "check", "tools"]);
    expect(exitCode).toBe(0);
    expect(envelope.command).toBe("source check");
    expect(envelope.result).toMatchObject({
      kind: "check-report",
      checks: [
        { kind: "source", path: tools },
        { kind: "profile", path: join(tools, "profiles/ci.yaml") },
      ],
      summary: { errors: 0 },
    });
  });

  it("checks the same source named by its registration ID", async () => {
    const { envelope } = await json(["source", "check", toolsId]);
    expect(envelope.result).toMatchObject({
      checks: [{ kind: "source", path: tools }, { kind: "profile" }],
      summary: { errors: 0 },
    });
  });

  it("checks a path without state: a fresh state directory stays absent", async () => {
    const fresh = join(root, "fresh-state");
    const { envelope } = await json(["source", "check", "sources/helpers"], { stateDir: fresh });
    expect(envelope.result).toMatchObject({
      checks: [{ kind: "source", path: helpers }],
      summary: { errors: 0 },
    });
    expect(await readdir(root)).not.toContain("fresh-state");
  });

  it("checks the current folder when no target is given", async () => {
    const run = await Effect.runPromise(
      runTackInProcess(["--json", "source", "check", "--state-dir", state], { cwd: helpers, home }),
    );
    expect(decodeEnvelope(run.stdout).result).toMatchObject({
      checks: [{ kind: "source", path: helpers }],
    });
  });

  it("falls back to the folder ./word when a one-word target names no registration, and says so", async () => {
    const { exitCode, envelope } = await json(["source", "check", "drafts"]);
    expect(exitCode).toBe(0);
    expect(envelope.result).toMatchObject({
      checks: [{ kind: "source", path: join(work, "drafts") }],
      summary: { errors: 0 },
    });
    expect(envelope.diagnostics).toEqual([
      expect.objectContaining({
        code: "check-target-folder",
        severity: "info",
        message: expect.stringContaining("./drafts"),
      }),
    ]);
    const text = await tack(["source", "check", "drafts"]);
    expect(text.stdout).toContain("No registered source has the label drafts");
  });

  it("reports a word that names no registration and no folder", async () => {
    const { exitCode, envelope } = await json(["source", "check", "nowhere"]);
    expect(exitCode).toBe(1);
    expect(envelope.result).toMatchObject({
      findings: [expect.objectContaining({ code: "source-not-found", severity: "error" })],
    });
  });

  it("refuses a label:name target, which names what a source holds", async () => {
    const { envelope } = await json(["source", "check", "tools:ci"]);
    expect(envelope.result).toMatchObject({
      findings: [expect.objectContaining({ code: "check-target-not-a-source" })],
    });
  });
});

describe("profile check", () => {
  it("checks one profile named by label:name, resolving its companion sources from state", async () => {
    const { exitCode, envelope } = await json(["profile", "check", "tools:ci"]);
    expect(exitCode).toBe(0);
    expect(envelope.command).toBe("profile check");
    expect(envelope.result).toMatchObject({
      checks: [{ kind: "profile", path: join(tools, "profiles/ci.yaml") }],
      summary: { errors: 0 },
    });
    const text = await tack(["profile", "check", "tools:ci"]);
    expect(text.stdout).toContain("Structure: valid · Source linkage: complete");
  });

  it("checks every profile of a source named by its label", async () => {
    const { envelope } = await json(["profile", "check", "tools"]);
    expect(envelope.result).toMatchObject({
      checks: [{ kind: "profile", path: join(tools, "profiles/ci.yaml") }],
    });
  });

  it("checks a profile file by path without state, with companion folders on the line", async () => {
    const fresh = join(root, "profile-state");
    const file = "sources/long-folder/team-tools/profiles/ci.yaml";
    const alone = await json(["profile", "check", file], { stateDir: fresh });
    expect(alone.exitCode).toBe(1);
    expect(alone.envelope.result).toMatchObject({
      findings: [expect.objectContaining({ code: "profile-source-unregistered" })],
    });
    const paired = await json(["profile", "check", file, "sources/helpers"], { stateDir: fresh });
    expect(paired.exitCode).toBe(0);
    expect(await readdir(root)).not.toContain("profile-state");
  });

  it("reports a profile name its source does not declare", async () => {
    const { exitCode, envelope } = await json(["profile", "check", "tools:nightly"]);
    expect(exitCode).toBe(1);
    expect(envelope.result).toMatchObject({
      findings: [expect.objectContaining({ code: "profile-not-found" })],
    });
  });
});

describe("what each check reads", () => {
  const codes = async (args: ReadonlyArray<string>) => {
    const { envelope } = await json(args);
    const { findings } = Schema.decodeUnknownSync(
      Schema.Struct({ findings: Schema.Array(Schema.Struct({ code: Schema.String })) }),
    )(envelope.result);
    return findings.map(({ code }) => code);
  };

  it("reads every profile of a source named by its tack.yaml", async () => {
    const { envelope } = await json([
      "profile",
      "check",
      "sources/long-folder/team-tools/tack.yaml",
      "sources/helpers",
    ]);
    expect(envelope.result).toMatchObject({
      checks: [{ kind: "profile", path: join(tools, "profiles/ci.yaml") }, { kind: "source" }],
    });
  });

  it("reads the profiles of the source above a folder inside it", async () => {
    const { envelope } = await json([
      "profile",
      "check",
      "sources/long-folder/team-tools/skills",
      "sources/helpers",
    ]);
    expect(envelope.result).toMatchObject({
      checks: [{ kind: "profile", path: join(tools, "profiles/ci.yaml") }, { kind: "source" }],
    });
  });

  it("refuses a file that is no profile, a folder in no source and a bundle that is a folder", async () => {
    await mkdir(join(work, "loose"), { recursive: true });
    await writeFile(join(work, "loose/notes.md"), "# Notes\n");
    expect(await codes(["profile", "check", "loose/notes.md"])).toEqual(["check-path-unsupported"]);
    expect(await codes(["profile", "check", "./loose"])).toEqual(["check-not-a-source"]);
    expect(await codes(["bundle", "check", "./loose"])).toEqual(["check-path-unsupported"]);
  });

  it("offers a source declaration for a folder of skills, past a link that leaves it", async () => {
    await mkdir(join(work, "loose-skills/plan"), { recursive: true });
    await writeFile(
      join(work, "loose-skills/plan/SKILL.md"),
      "---\nname: plan\ndescription: Use when planning.\n---\n\n# Plan\n",
    );
    await symlink(work, join(work, "loose-skills/outside"));
    const { exitCode, envelope } = await json(["source", "check", "./loose-skills"]);
    expect(exitCode).toBe(0);
    expect(envelope.result).toMatchObject({
      findings: [expect.objectContaining({ code: "check-not-a-source", severity: "warning" })],
    });
  });

  it("refuses the profiles of a registered source that is not healthy", async () => {
    const broken = join(work, "broken");
    await cp(join(work, "drafts"), broken, { recursive: true });
    await writeFile(
      join(broken, "tack.yaml"),
      "version: 1\nname: broken\nskills:\n  - path: skills\n",
    );
    expect((await json(["source", "add", broken, "--apply"])).exitCode).toBe(0);
    await writeFile(join(broken, "tack.yaml"), "version: 1\nname: [broken\n");
    expect(await codes(["profile", "check", "./broken"])).toContain("check-profile-source");
    expect(await codes(["profile", "check", "broken:ci"])).toContain("check-profile-source");
  });

  it("reports a registration ID no source carries, and label:name where a source is meant", async () => {
    const unknown = "00000000-0000-4000-8000-000000000009";
    expect(await codes(["source", "check", unknown])).toEqual(["source-not-found"]);
    const remove = await json(["source", "remove", unknown]);
    expect(remove.exitCode).not.toBe(0);
    expect(remove.envelope.diagnostics).toEqual([
      expect.objectContaining({ code: "source-not-found" }),
    ]);
    const named = await json(["source", "remove", "tools:ci"]);
    expect(named.envelope.diagnostics).toEqual([
      expect.objectContaining({ code: "source-not-found" }),
    ]);
  });
});

describe("bundle group", () => {
  it("exports, inspects and checks a bundle", async () => {
    const file = join(root, "ci.tar.gz");
    const exported = await json(["bundle", "export", "tools:ci", file, "--apply"]);
    expect(exported.exitCode).toBe(0);
    expect(exported.envelope.command).toBe("bundle export");
    const inspected = await json(["bundle", "inspect", file]);
    expect(inspected.envelope.command).toBe("bundle inspect");
    expect(inspected.exitCode).toBe(0);
    const checked = await json(["bundle", "check", file]);
    expect(checked.exitCode).toBe(0);
    expect(checked.envelope.result).toMatchObject({
      checks: [{ kind: "bundle", path: file }],
      summary: { errors: 0 },
    });
    const applied = await json(["bundle", "apply", file, "--user", "--target-home", home]);
    expect(applied.envelope.command).toBe("bundle apply");
  });
});

describe("removed top-level verbs", () => {
  it.each([["check"], ["types"]])("tack %s is no longer a command", async (verb) => {
    const run = await tack(["--json", verb]);
    expect(run.exitCode).not.toBe(0);
    expect(decodeEnvelope(run.stdout).diagnostics).toEqual([
      expect.objectContaining({ severity: "error" }),
    ]);
  });
});

describe("script types", () => {
  it("previews the types files in a source named by its label", async () => {
    expect((await json(["extension", "enable", "scripts"])).exitCode).toBe(0);
    const { exitCode, envelope } = await json(["script", "types", "tools"]);
    expect(exitCode).toBe(0);
    expect(envelope.command).toBe("script types");
    expect(envelope.plan).toMatchObject({ directory: tools });
  });

  it.each([["tools:ci"], ["00000000-0000-4000-8000-000000000009"]])(
    "reports %s, which names no source",
    async (target) => {
      const { exitCode, envelope } = await json(["script", "types", target]);
      expect(exitCode).not.toBe(0);
      expect(envelope.diagnostics).toEqual([expect.objectContaining({ code: "source-not-found" })]);
    },
  );
});

describe("the other source operands take a path, an ID or a label", () => {
  it("relocates a source named by its label, then by its old path", async () => {
    const moved = join(work, "sources/helpers-moved");
    await cp(helpers, moved, { recursive: true });
    const byLabel = await json(["source", "relocate", "helpers", moved]);
    expect(byLabel.exitCode).toBe(0);
    const byPath = await json(["source", "relocate", "sources/helpers-moved", helpers]);
    expect(byPath.exitCode).toBe(0);
  });

  it("saves a profile into a source named by its label", async () => {
    const { exitCode, envelope } = await json([
      "profile",
      "save",
      "tools",
      "nightly",
      "--input",
      "user",
    ]);
    expect(exitCode).toBe(0);
    expect(JSON.stringify(envelope.plan)).toContain(tools);
  });

  it("syncs one source named by its path", async () => {
    const { exitCode } = await json(["sync", "--user", "--source", "sources/helpers"]);
    expect(exitCode).toBe(0);
  });

  it("previews removing a source named by its path", async () => {
    const { exitCode, envelope } = await json(["source", "remove", "./sources/helpers"]);
    expect(exitCode).toBe(0);
    expect(envelope.plan).toMatchObject({ source: { label: "helpers" } });
  });
});

describe("tack source", () => {
  it("leads each row with the label, then the path, on one line", async () => {
    const run = await tack(["source"]);
    const lines = run.stdout.split("\n");
    // Labels share one column, so a shorter label is padded before its path.
    expect(lines).toContainEqual(expect.stringMatching(new RegExp(`^  ✓ tools +${tools}$`)));
    expect(lines).toContainEqual(expect.stringMatching(new RegExp(`^  ✓ helpers +${helpers}$`)));
  });
});
