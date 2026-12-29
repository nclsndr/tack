import { describe, expect, it } from "vitest";
import { testFolder } from "@tackup/test-kit/folders";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { stringify } from "yaml";
import { loadProjectCorpus } from "./project-corpus.ts";
import { checkReaderResource } from "./project-corpus.ts";
import type { ReaderProjectInput } from "./types.ts";

async function fixture(reader: unknown) {
  const sourcePath = await testFolder();
  const directoryPath = join(sourcePath, "docs");
  await mkdir(directoryPath);
  await writeFile(join(directoryPath, "guide.md"), "# Guide\n");
  await writeFile(join(directoryPath, "hidden.md"), "# Hidden\n");
  const path = join(sourcePath, "tack.yaml");
  const save = async (value: unknown) =>
    writeFile(
      path,
      stringify({ version: 1, docs: [{ name: "handbook", path: "docs", reader: value }] }),
    );
  await save(reader);
  const entry = {
    sourceRegistrationId: "source-a",

    name: "handbook",
    sourcePath,
    directoryPath,
    readerConfig: { kind: "source" as const, path },
  };
  const input: ReaderProjectInput = {
    project: { name: "demo", root: sourcePath },
    resources: [entry],
    issues: [],
  };
  return { sourcePath, directoryPath, path, save, input, entry };
}

const selection = { content: [{ root: "docs", exclude: ["hidden.md"] }] };

describe("source-owned YAML reader settings", () => {
  it("reads a docs entry and its settings from a declaration that also holds resource keys", async () => {
    const { input, path } = await fixture(selection);
    await writeFile(
      path,
      stringify({
        version: 1,
        name: "mixed",
        skills: [{ path: "skills", exclude: ["**/_*/**"] }],
        agents: [{ path: "agents" }],
        scripts: [{ name: "report", path: "tools/report.ts", description: "Report" }],
        docs: [{ name: "handbook", path: "docs", reader: selection }],
      }),
    );
    expect((await loadProjectCorpus(input)).pages.map((doc) => doc.title)).toEqual(["Guide"]);
  });

  it("reads the reader settings of a docs entry declared at ., which is the whole source folder", async () => {
    const { input, path, sourcePath } = await fixture(selection);
    await writeFile(join(sourcePath, "top.md"), "# Top\n");
    const declaration = (docs: unknown) => stringify({ version: 1, name: "source", docs });
    await writeFile(path, declaration([{ name: "handbook", path: ".", reader: selection }]));
    const whole = {
      ...input,
      resources: input.resources.map((resource) => ({ ...resource, directoryPath: sourcePath })),
    };
    expect((await loadProjectCorpus(whole)).pages.map((doc) => doc.title)).toEqual(["Guide"]);
    await writeFile(path, declaration([{ name: "handbook", path: "." }]));
    expect((await loadProjectCorpus(whole)).pages.map((doc) => doc.title).sort()).toEqual([
      "Guide",
      "Hidden",
      "Top",
    ]);
    await writeFile(path, declaration([{ name: "other", path: "." }]));
    expect((await loadProjectCorpus(whole)).issues).toEqual([
      expect.objectContaining({
        message: expect.stringContaining("handbook is no longer declared"),
      }),
    ]);
  });

  it("reads source settings beside profile publications without loading their modules", async () => {
    const { input, path } = await fixture(selection);
    await writeFile(
      path,
      stringify({
        version: 1,
        profiles: [{ name: "ci", path: "ci.yaml" }],
        docs: [{ name: "handbook", path: "docs", reader: selection }],
      }),
    );
    expect((await loadProjectCorpus(input)).pages.map((doc) => doc.title)).toEqual(["Guide"]);
  });

  it("loads inline settings, reloads saved edits, and returns to defaults when removed", async () => {
    const { input, save } = await fixture(selection);
    expect((await loadProjectCorpus(input)).pages.map((doc) => doc.title)).toEqual(["Guide"]);
    await save({ content: [{ root: "docs", exclude: ["guide.md"] }] });
    expect((await loadProjectCorpus(input)).pages.map((doc) => doc.title)).toEqual(["Hidden"]);
    await save(undefined);
    expect((await loadProjectCorpus(input)).pages.map((doc) => doc.title)).toEqual([
      "Guide",
      "Hidden",
    ]);
  });

  it.each([
    ["exclude", ["Guide", "Hidden"]],
    ["include", ["Deep"]],
  ])("reads a plain folder name in %s as the folder and all below it", async (list, titles) => {
    const { input, directoryPath, save } = await fixture({});
    await mkdir(join(directoryPath, "drafts/old"), { recursive: true });
    await writeFile(join(directoryPath, "drafts/old/deep.md"), "# Deep\n");
    await save({ content: [{ root: "docs", [list]: ["drafts"] }] });
    expect((await loadProjectCorpus(input)).pages.map((doc) => doc.title)).toEqual(titles);
  });

  it.each(["yaml", "yml"])(
    "loads a linked %s file and keeps its paths source-relative",
    async (extension) => {
      const { input, sourcePath, save } = await fixture({});
      await mkdir(join(sourcePath, "reader"));
      const path = join(sourcePath, `reader/handbook.${extension}`);
      await writeFile(path, "# Reader selection\n" + stringify(selection));
      await save(`reader/handbook.${extension}`);
      const loaded = await loadProjectCorpus(input);
      expect(loaded.complete).toBe(true);
      expect(loaded.pages.map((doc) => doc.title)).toEqual(["Guide"]);
      expect(loaded.resources[0]?.settings?.settingsPath).toBe(path);
      await writeFile(path, "content:\n  - root: docs\n    exclude: [guide.md]\n");
      expect((await loadProjectCorpus(input)).pages.map((doc) => doc.title)).toEqual(["Hidden"]);
    },
  );

  it.each([
    null,
    false,
    3,
    [],
    { typo: true },
    { version: 1 },
    { navigation: { preset: "folders" } },
    { layouts: { preset: "reader" } },
    { components: { preset: "standard" } },
    { metadata: { types: ["guide"] } },
    { components: { module: "" } },
    { content: [{ root: "../outside" }] },
    { navigation: { archive: ["../outside"] } },
    "reader.json",
    "../reader.yaml",
    "/tmp/reader.yaml",
    "reader\\handbook.yaml",
    { content: [] },
    { content: [{ root: "docs", include: [] }] },
    { content: [{ root: "other" }] },
    { navigation: { archive: ["other"] } },
    { components: { module: "missing.tsx" } },
    "missing.yaml",
  ])("isolates invalid reader settings %j from a healthy sibling", async (reader) => {
    const { input, entry, sourcePath } = await fixture(reader);
    await mkdir(join(sourcePath, "other"));
    input.resources.push({ ...entry, name: "healthy", readerConfig: undefined });
    const corpus = await loadProjectCorpus(input);
    expect(corpus.complete).toBe(false);
    expect(corpus.issues).toMatchObject([
      { resource: { name: "handbook" }, code: "resource-load" },
    ]);
    expect(corpus.pages.map((doc) => doc.title)).toEqual(["Guide", "Hidden"]);
    // The check refuses the same settings, with the same words.
    const { message, invalidSettings } = corpus.issues[0] ?? {};
    expect(await checkReaderResource(entry)).toEqual({
      refusal: { message, ...(invalidSettings === undefined ? {} : { invalidSettings }) },
      failedImports: [],
      importsChecked: true,
    });
  });

  it("accepts in the check what a load accepts", async () => {
    const { entry, save } = await fixture(selection);
    for (const reader of [selection, {}, undefined]) {
      await save(reader);
      expect(await checkReaderResource(entry)).toEqual({ failedImports: [], importsChecked: true });
    }
  });

  it("refuses reader.metadata like any key it does not know, naming the key and the file", async () => {
    const { input, path, sourcePath, save } = await fixture({
      metadata: { preset: "working-docs" },
      theme: "dark",
    });
    expect((await loadProjectCorpus(input)).issues).toMatchObject([
      {
        message: `${path}: reader.metadata: Expected no excess property; reader.theme: Expected no excess property`,
        invalidSettings: { file: path, keys: ["reader.metadata", "reader.theme"] },
      },
    ]);
    const linked = join(sourcePath, "reader.yaml");
    await writeFile(linked, "metadata:\n  types: [guide]\n");
    await save("reader.yaml");
    expect((await loadProjectCorpus(input)).issues).toMatchObject([
      {
        message: `${linked}: metadata: Expected no excess property`,
        invalidSettings: { file: linked, keys: ["metadata"] },
      },
    ]);
  });

  it.each([
    ["an inline rule", { navigation: { archive: [] } }, ["reader.navigation.archive"]],
    ["an inline unknown key", { navigation: { preset: "folders" } }, ["reader.navigation.preset"]],
    [
      "inline problems",
      { navigation: { preset: "folders" }, layouts: { preset: "reader" } },
      ["reader.navigation.preset", "reader.layouts.preset"],
    ],
  ])("names %s by its place in tack.yaml", async (_case, reader, keys) => {
    const { input, path } = await fixture(reader);
    expect((await loadProjectCorpus(input)).issues).toMatchObject([
      { code: "resource-load", invalidSettings: { file: path, keys } },
    ]);
  });

  it("refuses a content pattern by its key, each with what to write instead", async () => {
    const { input, path } = await fixture({
      content: [{ root: "docs", include: ["!hidden.md"], exclude: ["", "/guide.md"] }],
    });
    const [issue] = (await loadProjectCorpus(input)).issues;
    expect(issue).toMatchObject({
      code: "resource-load",
      invalidSettings: {
        file: path,
        keys: [
          "reader.content[0].include[0]",
          "reader.content[0].exclude[0]",
          "reader.content[0].exclude[1]",
        ],
      },
    });
    expect(issue?.message).toContain(
      'content[0].include[0]: The pattern "!hidden.md" starts with "!". Write it without the "!" in exclude',
    );
    expect(issue?.message).toContain("content[0].exclude[0]: The pattern is empty.");
    expect(issue?.message).toContain(
      'content[0].exclude[1]: The pattern "/guide.md" starts with "/"',
    );
  });

  it("names invalid linked settings by their place in the linked file", async () => {
    const { input, sourcePath } = await fixture("reader.yaml");
    const linked = join(sourcePath, "reader.yaml");
    await writeFile(linked, "navigation:\n  archive: []\n");
    expect((await loadProjectCorpus(input)).issues).toMatchObject([
      { invalidSettings: { file: linked, keys: ["navigation.archive"] } },
    ]);
  });

  it("names the whole reader block, or only the linked file, when the settings are no mapping", async () => {
    const { input, path, sourcePath, save } = await fixture(3);
    expect((await loadProjectCorpus(input)).issues).toMatchObject([
      { invalidSettings: { file: path, keys: ["reader"] } },
    ]);
    const linked = join(sourcePath, "reader.yaml");
    await writeFile(linked, "- content\n");
    await save("reader.yaml");
    const [issue] = (await loadProjectCorpus(input)).issues;
    expect(issue?.message).toMatch(`${linked}: Expected object`);
    expect(issue).not.toHaveProperty("invalidSettings");
  });

  it("names no setting when the settings are valid but a path they name is not", async () => {
    const { input } = await fixture({ content: [{ root: "../outside" }] });
    const [issue] = (await loadProjectCorpus(input)).issues;
    expect(issue?.code).toBe("resource-load");
    expect(issue).not.toHaveProperty("invalidSettings");
  });

  it("reports malformed or missing linked YAML and recovers after a saved repair", async () => {
    const { input, sourcePath } = await fixture("reader.yaml");
    const path = join(sourcePath, "reader.yaml");
    expect((await loadProjectCorpus(input)).complete).toBe(false);
    await writeFile(path, "components: [\n");
    expect((await loadProjectCorpus(input)).issues[0]?.message).toMatch(/valid YAML/);
    await writeFile(path, "{}\n");
    expect((await loadProjectCorpus(input)).complete).toBe(true);
  });

  it("rejects a linked YAML symlink outside the registered source", async () => {
    const { input, sourcePath } = await fixture("reader.yaml");
    const outside = await fixture({});
    await symlink(outside.path, join(sourcePath, "reader.yaml"));
    expect((await loadProjectCorpus(input)).issues[0]?.message).toBe(
      "reader.yaml resolves outside the registered source.",
    );
  });

  it("rejects a direct JSON file reference", async () => {
    const { input, entry } = await fixture({});
    entry.readerConfig.path = "reader.json";
    const corpus = await loadProjectCorpus(input);
    expect(corpus.issues[0]?.message).toBe(
      "reader.json: reader settings must use a .yaml or .yml file.",
    );
  });

  it("selects inline configuration by name within a source", async () => {
    const { input, path, entry } = await fixture({});
    await writeFile(
      path,
      stringify({
        version: 1,
        docs: [
          { name: "handbook", path: "docs", reader: selection },
          {
            name: "handbook",

            path: "docs",
            reader: { content: [{ root: "docs", exclude: ["guide.md"] }] },
          },
        ],
      }),
    );
    input.resources.push({ ...entry });
    const corpus = await loadProjectCorpus(input);
    expect(corpus.complete).toBe(true);
    expect(corpus.pages.map((doc) => doc.title)).toEqual(["Guide", "Guide"]);
  });

  it("ignores malformed sibling declarations when reading a healthy resource", async () => {
    const { input, path } = await fixture({});
    await writeFile(
      path,
      stringify({
        version: 1,
        docs: [
          null,
          { name: 42 },
          { name: "bad-owner", owner: "unknown" },
          { name: "handbook", path: "docs", reader: selection },
        ],
      }),
    );
    const corpus = await loadProjectCorpus(input);
    expect(corpus.issues).toEqual([]);
    expect(corpus.pages.map((doc) => doc.title)).toEqual(["Guide"]);
  });

  it("reports a removed resource declaration and malformed source YAML", async () => {
    const { input, path } = await fixture({});
    await writeFile(path, "version: 1\ndocs: []\n");
    expect((await loadProjectCorpus(input)).issues[0]?.message).toMatch(/no longer declared/);
    await writeFile(path, "version: 1\ndocs: [\n");
    expect((await loadProjectCorpus(input)).issues[0]?.message).toMatch(/valid YAML/);
    await writeFile(path, "version: 1\ndocs: wrong\n");
    expect((await loadProjectCorpus(input)).complete).toBe(false);
  });

  it("takes any type, status and tag a page gives", async () => {
    const { input, directoryPath } = await fixture(selection);
    await writeFile(
      join(directoryPath, "guide.md"),
      "---\ntype: research\nstatus: exploring\ntags: [new-tag]\n---\n# Guide\n",
    );
    const corpus = await loadProjectCorpus(input);
    expect(corpus.complete).toBe(true);
    expect(corpus.pages[0]?.metadata).toMatchObject({
      type: "research",
      status: "exploring",
      tags: ["new-tag"],
    });
  });

  it("resolves inline modules and loads every page tag", async () => {
    const { input, sourcePath } = await fixture({ components: { module: "components.tsx" } });
    await writeFile(join(sourcePath, "components.tsx"), "export const components = {};\n");
    await writeFile(join(sourcePath, "docs", "guide.md"), "---\ntags: [first]\n---\n# Guide\n");
    const corpus = await loadProjectCorpus(input);
    expect(corpus.complete).toBe(true);
    expect(corpus.resources[0]?.settings?.components.module).toBe(
      join(sourcePath, "components.tsx"),
    );
    await writeFile(
      join(sourcePath, "docs", "guide.md"),
      "---\ntags: [undeclared]\n---\n# Guide\n",
    );
    const refreshed = await loadProjectCorpus(input);
    expect(refreshed.complete).toBe(true);
    expect(refreshed.issues).toEqual([]);
    expect(refreshed.pages[0]?.metadata.tags).toEqual(["undeclared"]);
  });
});
