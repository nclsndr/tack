/* oxlint-disable typescript/no-unsafe-type-assertion -- Tests read JSON envelopes whose shape each test asserts. */
import { skillText } from "#test/support/source-tree.ts";
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { expectPartial } from "#test/support/envelope.ts";
import { git } from "#test/support/git.ts";
import { makeSystemWorld, treeSnapshot } from "#test/support/import-system.ts";

/** `import check` end to end: the envelope, nothing written, and the commands it prints. */

const first = {
  files: {
    "skills/pdf/SKILL.md": skillText("pdf"),
    "skills/docx/SKILL.md": skillText("docx"),
  },
} as const;
// The second commit sits on another branch until a test moves `main` to it.
const second = {
  branch: "next",
  files: {
    "skills/pdf/SKILL.md": `${skillText("pdf")}\nA new section.\n`,
    "skills/pdf/notes.md": "notes\n",
  },
} as const;

type CheckEntry = {
  readonly reference: string;
  readonly upstream: { readonly state: string; readonly revision?: string };
  readonly next: ReadonlyArray<ReadonlyArray<string>>;
};

const entriesOf = (result: unknown) => (result as { imports: ReadonlyArray<CheckEntry> }).imports;

const importAll = ["import", "add", "github:acme/skills", "--all", "--into", "personal-brain"];

describe("import check", () => {
  it("reports a moved upstream without writing, and its printed commands take the new version", async () => {
    const world = await makeSystemWorld({ inProcess: true, commits: [first, second] });
    const [old, next] = world.revisions;
    expect((await world.json([...importAll, "--apply"])).envelope.classification).toBe("success");

    const unchanged = await world.json(["import", "check"]);
    expect(unchanged.envelope).toMatchObject({
      command: "import check",
      classification: "success",
    });
    expect(entriesOf(unchanged.envelope.result).map((entry) => entry.upstream)).toEqual([
      { state: "unchanged", revision: old },
      { state: "unchanged", revision: old },
    ]);

    // The upstream default branch moves; only pdf's folder changes.
    await git(join(world.remotes, "acme", "skills.git"), [
      "update-ref",
      "refs/heads/main",
      next ?? "",
    ]);
    const stateBefore = await readFile(join(world.state, "state.json"), "utf8");
    const treeBefore = await treeSnapshot(world.brain);

    const checked = await world.json(["import", "check", "--diff"]);
    expect(checked.envelope.classification).toBe("success");
    const [docx, pdf] = entriesOf(checked.envelope.result);
    expect(docx).toMatchObject({ upstream: { state: "unchanged", revision: next }, next: [] });
    expect(pdf).toMatchObject({
      reference: "personal-brain:pdf",
      upstream: {
        state: "changed",
        revision: next,
        added: ["notes.md"],
        changed: ["SKILL.md"],
        removed: [],
        diff: [
          { path: "SKILL.md", text: true, lines: expect.arrayContaining(["+A new section."]) },
          { path: "notes.md", text: true, lines: ["@@ -0,0 +1 @@", "+notes"] },
        ],
      },
    });
    const text = await world.run(["import", "check"]);
    expect(text.stdout).toContain("upstream changed at");
    expect(text.stdout).toContain("tack import remove personal-brain:pdf --apply");
    expect(text.stdout).not.toContain("+A new section.");

    // Read-only: nothing in the source or the state changed.
    expect(await treeSnapshot(world.brain)).toEqual(treeBefore);
    expect(await readFile(join(world.state, "state.json"), "utf8")).toBe(stateBefore);

    // The printed commands are accepted as printed and take the new version.
    for (const command of pdf?.next ?? []) {
      expect(command[0]).toBe("tack");
      const run = await world.json(command.slice(1));
      expect(run.envelope.classification).toBe("success");
    }
    const after = await world.json(["import", "check", "pdf"]);
    expect(entriesOf(after.envelope.result)).toMatchObject([
      { reference: "personal-brain:pdf", upstream: { state: "unchanged", revision: next } },
    ]);
  }, 60_000);

  it("names --force for a locally changed copy, and reports an upstream it cannot reach without failing the others", async () => {
    const world = await makeSystemWorld({ inProcess: true, commits: [first, second] });
    const [, next] = world.revisions;
    expect((await world.json([...importAll, "--apply"])).envelope.classification).toBe("success");
    await writeFile(join(world.brain, "skills/pdf/SKILL.md"), "edited\n");
    await git(join(world.remotes, "acme", "skills.git"), [
      "update-ref",
      "refs/heads/main",
      next ?? "",
    ]);
    const pdf = entriesOf((await world.json(["import", "check", "pdf"])).envelope.result)[0];
    expect(pdf?.next[0]).toEqual([
      "tack",
      "import",
      "remove",
      "personal-brain:pdf",
      "--force",
      "--apply",
    ]);

    // The remote disappears: each import reports it, the run is partial, nothing fails.
    await rename(join(world.remotes, "acme"), join(world.remotes, "gone"));
    const run = await world.run(["--json", "import", "check"]);
    const offline = { envelope: expectPartial(run) };
    expect(entriesOf(offline.envelope.result).map((entry) => entry.upstream.state)).toEqual([
      "not-checked",
      "not-checked",
    ]);
    expect(offline.envelope.diagnostics).toMatchObject([
      { code: "import-upstream-not-checked", severity: "warning" },
      { code: "import-upstream-not-checked", severity: "warning" },
    ]);
    const text = await world.run(["import", "check"]);
    expect(text.stdout).toContain("upstream not checked:");
  }, 60_000);

  it("fails on a reference that names no imported skill", async () => {
    const world = await makeSystemWorld({ inProcess: true, commits: [first] });
    const run = await world.json(["import", "check", "nope"]);
    expect(run.envelope).toMatchObject({
      status: "failure",
      diagnostics: [{ code: "import-not-found" }],
    });
  }, 60_000);
});
