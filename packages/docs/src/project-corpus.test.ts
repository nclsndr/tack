import { stringify } from "yaml";
import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { seedFiles, testFolder } from "@tackup/test-kit/folders";
import { mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { unified } from "unified";
import { readerBoot } from "./boot.ts";
import { createCorpusLoader, type CorpusLoader } from "./corpus/loader.ts";
import { readerCacheKey } from "./corpus/cache-key.ts";
import { buildCacheOf, claimBuildCache, fileCorpusStore } from "./corpus/store.ts";
import { folderBytes } from "./corpus/store.test-support.ts";
import { loadProjectForSearch } from "./corpus-effects.ts";
import { writeStamps } from "./engine-stamps.ts";
import { corpusIconNames } from "./icons/collect.ts";
import { readerPackages } from "./host.ts";
import { checkReaderResource, loadProjectCorpus } from "./project-corpus.ts";
import type { ReaderPage, ReaderProjectCorpus, ReaderProjectInput } from "./types.ts";

async function resource() {
  const sourcePath = await testFolder();
  const directoryPath = join(sourcePath, "docs");
  await mkdir(directoryPath);
  return { sourcePath, directoryPath };
}

describe("project reader corpus", () => {
  it("loads healthy optional Markdown resources while reporting another resource's failure", async () => {
    const healthy = await resource();
    const broken = await resource();
    await Promise.all([
      writeFile(join(healthy.directoryPath, "guide.md"), "# Shared guide\n\nSaved prose.\n"),
      writeFile(
        join(healthy.directoryPath, "reference.mdx"),
        "---\ntitle: Reference page\ntype: source-guide\nstatus: inherited\ntags: [source, ordinary]\ndescription: Existing source metadata\nsidebar_position: 2\n---\n\n# Reference\n",
      ),
      writeFile(
        join(broken.directoryPath, "broken.mdx"),
        'import Detail from "./missing.mdx"\n\n<Detail />\n',
      ),
    ]);
    const input = {
      project: { name: "Tack", root: "/project" },
      resources: [
        {
          sourceRegistrationId: "source-a",

          name: "docs-a",
          ...healthy,
        },
        {
          sourceRegistrationId: "source-b",

          name: "docs-b",
          ...broken,
        },
      ],
      issues: [],
    } satisfies ReaderProjectInput;

    const corpus = await loadProjectCorpus(input);

    expect(corpus.complete).toBe(false);
    expect(corpus.pages).toMatchObject([
      {
        title: "Shared guide",
        relativePath: "guide.md",
        route: "/docs/source-a/docs-a/guide",
        resource: {
          sourceRegistrationId: "source-a",

          name: "docs-a",
          sourcePath: healthy.sourcePath,
        },
      },
      {
        title: "Reference page",
        relativePath: "reference.mdx",
        route: "/docs/source-a/docs-a/reference",
      },
    ]);
    expect(corpus.issues).toMatchObject([
      {
        resource: { sourceRegistrationId: "source-b", name: "docs-b" },
        sourcePath: broken.sourcePath,
        code: "document-load",
        path: join(broken.directoryPath, "broken.mdx"),
      },
    ]);
    expect(corpus.resources).toHaveLength(2);
  });

  it("reports every malformed page once and keeps valid siblings available", async () => {
    const entry = await resource();
    await Promise.all([
      writeFile(join(entry.directoryPath, "one.md"), "# One\n"),
      writeFile(join(entry.directoryPath, "two.md"), "# Two\n"),
      writeFile(join(entry.directoryPath, "three.mdx"), "# Three\n"),
      writeFile(join(entry.directoryPath, "bad-one.mdx"), "# Bad\n\n<Unclosed>\n"),
      writeFile(
        join(entry.directoryPath, "bad-two.mdx"),
        'import Gone from "./missing.mdx"\n\n<Gone />\n',
      ),
    ]);

    const corpus = await loadProjectCorpus({
      project: { name: "Tack", root: "/project" },
      resources: [{ sourceRegistrationId: "source-a", name: "docs-a", ...entry }],
      issues: [],
    });

    expect(corpus.pages.map((page) => page.relativePath)).toEqual([
      "one.md",
      "three.mdx",
      "two.md",
    ]);
    expect(corpus.issues.map((issue) => [issue.code, issue.path])).toEqual([
      ["document-load", join(entry.directoryPath, "bad-one.mdx")],
      ["document-load", join(entry.directoryPath, "bad-two.mdx")],
    ]);
    for (const issue of corpus.issues) expect(issue.message).toContain(issue.path);
    expect(corpus.complete).toBe(false);
  });

  it("leaves one resource unavailable for broken reader settings without hiding another resource", async () => {
    const broken = await resource();
    const healthy = await resource();
    const configPath = join(broken.sourcePath, "reader.yaml");
    await Promise.all([
      writeFile(configPath, "version: 1\ncontent: [unterminated\n"),
      writeFile(join(broken.directoryPath, "hidden.md"), "# Hidden\n"),
      writeFile(join(healthy.directoryPath, "visible.md"), "# Visible\n"),
    ]);

    const corpus = await loadProjectCorpus({
      project: { name: "Tack", root: "/project" },
      resources: [
        {
          sourceRegistrationId: "source-a",

          name: "broken",
          ...broken,
          readerConfig: { kind: "source", path: configPath },
        },
        { sourceRegistrationId: "source-a", name: "healthy", ...healthy },
      ],
      issues: [],
    });

    expect(corpus.pages.map((page) => page.title)).toEqual(["Visible"]);
    expect(corpus.issues).toHaveLength(1);
    expect(corpus.issues[0]).toMatchObject({
      resource: { name: "broken" },
      code: "resource-load",
    });
    expect(corpus.issues[0]?.path).toBeUndefined();
    expect(corpus.issues[0]?.message).toContain(configPath);
    expect(corpus.complete).toBe(false);
  });

  it("leaves a resource unavailable when a source module does not compile", async () => {
    const entry = await resource();
    await Promise.all([
      writeFile(join(entry.directoryPath, "plain.md"), "# Plain\n\nneedle prose\n"),
      writeFile(join(entry.sourcePath, "components.tsx"), "export const components = {{{ broken\n"),
      writeFile(
        join(entry.sourcePath, "tack.yaml"),
        stringify({
          version: 1,
          docs: [
            {
              name: "docs-a",
              path: "docs",
              reader: {
                content: [{ root: "docs", include: ["**/*.md"], exclude: [] }],
                components: { module: "components.tsx" },
              },
            },
          ],
        }),
      ),
    ]);
    const input = {
      project: { name: "Tack", root: "/project" },
      resources: [
        {
          sourceRegistrationId: "source-a",

          name: "docs-a",
          ...entry,
          readerConfig: { kind: "source", path: join(entry.sourcePath, "tack.yaml") },
        },
      ],
      issues: [],
    } satisfies ReaderProjectInput;

    const corpus = await loadProjectCorpus(input);
    expect(corpus.pages).toEqual([]);
    expect(corpus.issues).toMatchObject([
      {
        code: "resource-load",
        message: expect.stringContaining(`${join(entry.sourcePath, "components.tsx")}:1: `),
      },
    ]);
  });

  it("keeps the content of explicit reader settings inside its docs resource", async () => {
    const entry = await resource();
    await mkdir(join(entry.sourcePath, "outside"));
    const configPath = join(entry.sourcePath, "tack.yaml");
    const reader = { content: [{ root: "outside", include: ["**/*.mdx"], exclude: [] }] };
    await writeFile(
      configPath,
      stringify({ version: 1, docs: [{ name: "docs-a", path: "docs", reader }] }),
    );

    const corpus = await loadProjectCorpus({
      project: { name: "Tack", root: "/project" },
      resources: [
        {
          sourceRegistrationId: "source-a",

          name: "docs-a",
          ...entry,
          readerConfig: { kind: "source", path: configPath },
        },
      ],
      issues: [],
    });

    expect(corpus.pages).toEqual([]);
    expect(corpus.issues[0]?.message).toBe(
      `docs-a: reader settings content must stay inside the docs resource ${entry.directoryPath}.`,
    );
  });

  it("loads a resource whose configured content roots and archive folders are absent", async () => {
    const entry = await resource();
    const configPath = join(entry.sourcePath, "tack.yaml");
    const reader = {
      content: [{ root: "docs" }, { root: "docs/decisions" }, { root: "docs/research" }],
      navigation: { archive: ["docs/archive"] },
    };
    await Promise.all([
      writeFile(join(entry.directoryPath, "guide.md"), "# Guide\n"),
      writeFile(
        configPath,
        stringify({ version: 1, docs: [{ name: "docs-a", path: "docs", reader }] }),
      ),
    ]);
    const input = {
      project: { name: "Tack", root: "/project" },
      resources: [
        {
          sourceRegistrationId: "source-a",

          name: "docs-a",
          ...entry,
          readerConfig: { kind: "source", path: configPath },
        },
      ],
      issues: [],
    } satisfies ReaderProjectInput;

    const before = await loadProjectCorpus(input);
    expect(before.issues).toEqual([]);
    expect(before.complete).toBe(true);
    expect(before.pages.map((page) => page.relativePath)).toEqual(["guide.md"]);

    await mkdir(join(entry.directoryPath, "decisions"));
    await writeFile(join(entry.directoryPath, "decisions", "choice.md"), "# Choice\n");
    const after = await loadProjectCorpus(input);
    expect(after.issues).toEqual([]);
    expect(after.pages.map((page) => page.relativePath)).toEqual([
      "decisions/choice.md",
      "guide.md",
    ]);
  });

  it("merges a partial source configuration with ordinary Markdown defaults", async () => {
    const entry = await resource();
    const configPath = join(entry.sourcePath, "tack.yaml");
    const reader = {
      content: [{ root: "docs" }],
      navigation: {},
      layouts: {},
      components: { module: "docs/components.tsx" },
    };
    await Promise.all([
      writeFile(join(entry.directoryPath, "guide.md"), "---\ntags: [source-tag]\n---\n# Guide\n"),
      writeFile(join(entry.directoryPath, "components.tsx"), "export const Card = () => <div />\n"),
      writeFile(
        configPath,
        stringify({ version: 1, docs: [{ name: "docs", path: "docs", reader }] }),
      ),
    ]);
    const corpus = await loadProjectCorpus({
      project: { name: "Tack", root: "/project" },
      resources: [
        {
          sourceRegistrationId: "source-a",

          name: "docs",
          ...entry,
          readerConfig: { kind: "source", path: configPath },
        },
      ],
      issues: [],
    });
    expect(corpus.complete).toBe(true);
    expect(corpus.pages[0]).toMatchObject({
      title: "Guide",
      metadata: { tags: ["source-tag"] },
    });
  });

  it("isolates a broken source component and includes it after a saved repair", async () => {
    const healthy = await resource();
    const broken = await resource();
    await Promise.all([
      writeFile(join(healthy.directoryPath, "guide.md"), "# Healthy\n"),
      writeFile(
        join(broken.directoryPath, "guide.mdx"),
        'import Card from "./card.tsx"\n\n<Card />\n',
      ),
      writeFile(
        join(broken.directoryPath, "card.tsx"),
        '// import "./comment-only-missing.ts"\nimport type { MissingType } from "./type-only.ts"\nimport "./style.css"\nimport values from "./values.json"\nimport { label } from "./missing.ts"\nexport default () => <div>{label}{values.suffix}</div>\n',
      ),
      writeFile(join(broken.directoryPath, "values.json"), '{"suffix":"!"}\n'),
      writeFile(
        join(broken.directoryPath, "style.css"),
        '@import "./nested.css";\n.card { background: url("./icon.svg"); color: green; }\n',
      ),
      writeFile(join(broken.directoryPath, "nested.css"), ".nested { color: black; }\n"),
      writeFile(
        join(broken.directoryPath, "icon.svg"),
        '<svg xmlns="http://www.w3.org/2000/svg"/>\n',
      ),
    ]);
    const input = {
      project: { name: "Tack", root: "/project" },
      resources: [
        { sourceRegistrationId: "source-a", name: "docs", ...healthy },
        { sourceRegistrationId: "source-b", name: "docs", ...broken },
      ],
      issues: [],
    } satisfies ReaderProjectInput;

    const failed = await loadProjectCorpus(input);
    expect(failed.pages.map((page) => page.title)).toEqual(["Healthy"]);
    expect(failed.issues[0]).toMatchObject({
      resource: { sourceRegistrationId: "source-b" },
      code: "document-load",
      path: join(broken.directoryPath, "guide.mdx"),
    });

    await writeFile(join(broken.directoryPath, "missing.ts"), 'export const label = "Recovered"\n');
    const repaired = await loadProjectCorpus(input);
    expect(repaired.complete).toBe(true);
    expect(repaired.pages.map((page) => page.title)).toEqual(["Healthy", "guide"]);
  });

  it("isolates an MDX page with a missing bare package import", async () => {
    const healthy = await resource();
    const broken = await resource();
    await Promise.all([
      writeFile(join(healthy.directoryPath, "guide.md"), "# Healthy\n"),
      writeFile(
        join(broken.directoryPath, "guide.mdx"),
        'import Widget from "certainly-missing-tack-reader-package"\n\n# Broken\n\n<Widget />\n',
      ),
    ]);
    const corpus = await loadProjectCorpus({
      project: { name: "Tack", root: "/project" },
      resources: [
        { sourceRegistrationId: "healthy", name: "docs", ...healthy },
        { sourceRegistrationId: "broken", name: "docs", ...broken },
      ],
      issues: [],
    });
    expect(corpus.pages.map((page) => page.title)).toEqual(["Healthy"]);
    expect(corpus.issues).toMatchObject([
      { resource: { sourceRegistrationId: "broken", name: "docs" } },
    ]);
  });

  it("provides React DOM to a source component module, so it can use a portal", async () => {
    const source = await resource();
    await Promise.all([
      writeFile(
        join(source.directoryPath, "portal.tsx"),
        'import { createPortal } from "react-dom";\nexport const Portal = () => createPortal(<p>Out</p>, document.body);\n',
      ),
      writeFile(
        join(source.directoryPath, "page.mdx"),
        'import { Portal } from "./portal.tsx"\nimport { flushSync } from "react-dom"\n\n# Portal page\n\n<Portal />\n',
      ),
    ]);
    const corpus = await loadProjectCorpus({
      project: { name: "Tack", root: "/project" },
      resources: [{ sourceRegistrationId: "portal", name: "docs", ...source }],
      issues: [],
    });
    expect(corpus.issues).toEqual([]);
    expect(corpus.pages.map((page) => page.title)).toEqual(["Portal page"]);
  });

  it("provides its own components to a page as @tackup/docs", async () => {
    const source = await resource();
    await writeFile(
      join(source.directoryPath, "page.mdx"),
      'import { Icon } from "@tackup/docs"\n\n# Components page\n\n<Icon name="house" />\n',
    );
    const corpus = await loadProjectCorpus({
      project: { name: "Tack", root: "/project" },
      resources: [{ sourceRegistrationId: "components", name: "docs", ...source }],
      issues: [],
    });
    expect(corpus.issues).toEqual([]);
    expect(corpus.pages.map((page) => page.title)).toEqual(["Components page"]);
  });

  it("rejects an absolute MDX import without losing a healthy resource", async () => {
    const healthy = await resource();
    const broken = await resource();
    await Promise.all([
      writeFile(join(healthy.directoryPath, "guide.md"), "# Healthy\n"),
      writeFile(
        join(broken.directoryPath, "guide.mdx"),
        'import Widget from "/outside-source.ts"\n\n# Broken\n\n<Widget />\n',
      ),
    ]);
    const corpus = await loadProjectCorpus({
      project: { name: "Tack", root: "/project" },
      resources: [
        { sourceRegistrationId: "healthy", name: "docs", ...healthy },
        { sourceRegistrationId: "broken", name: "docs", ...broken },
      ],
      issues: [],
    });
    expect(corpus.pages.map((page) => page.title)).toEqual(["Healthy"]);
    expect(corpus.issues[0]?.message).toContain("must stay relative");
  });
  it("compiles extensionless, cyclic and package imports of source components", async () => {
    const source = await resource();
    const fixturePackage = join(source.directoryPath, "node_modules", "tack-fixture-widget");
    await mkdir(fixturePackage, { recursive: true });
    await Promise.all([
      writeFile(
        join(fixturePackage, "package.json"),
        JSON.stringify({ name: "tack-fixture-widget", type: "module", main: "index.js" }),
      ),
      writeFile(join(fixturePackage, "index.js"), 'export default () => "widget";\n'),
      writeFile(
        join(source.directoryPath, "label.js"),
        'import { suffix } from "./cycle-a";\nexport const label = `Label${suffix}`;\n',
      ),
      writeFile(
        join(source.directoryPath, "cycle-a.ts"),
        'import { mark } from "./cycle-b.ts";\nexport const suffix = mark;\nexport const prefix = "a";\n',
      ),
      writeFile(
        join(source.directoryPath, "cycle-b.ts"),
        'import { prefix } from "./cycle-a.ts";\nexport const mark = () => prefix;\n',
      ),
      writeFile(
        join(source.directoryPath, "first.mdx"),
        'import { label } from "./label"\nimport Widget from "tack-fixture-widget"\n\n# First\n\n<Widget />\n',
      ),
      writeFile(
        join(source.directoryPath, "second.mdx"),
        'import Widget from "tack-fixture-widget"\n\n# Second\n\n<Widget />\n',
      ),
    ]);

    const corpus = await loadProjectCorpus({
      project: { name: "Tack", root: "/project" },
      resources: [{ sourceRegistrationId: "imports", name: "docs", ...source }],
      issues: [],
    });

    expect(corpus.issues).toEqual([]);
    expect(corpus.pages.map((page) => page.title)).toEqual(["First", "Second"]);
  });

  it("loads a .jsx source component that contains JSX", async () => {
    const source = await resource();
    await Promise.all([
      writeFile(
        join(source.directoryPath, "card.jsx"),
        'import { label } from "./label.ts";\nexport default () => <b>{label}</b>;\n',
      ),
      writeFile(join(source.directoryPath, "label.ts"), 'export const label = "Card";\n'),
      writeFile(
        join(source.directoryPath, "guide.mdx"),
        'import Card from "./card.jsx"\n\n# Guide\n\n<Card />\n',
      ),
    ]);

    const corpus = await loadProjectCorpus({
      project: { name: "Tack", root: "/project" },
      resources: [{ sourceRegistrationId: "jsx", name: "docs", ...source }],
      issues: [],
    });

    expect(corpus.issues).toEqual([]);
    expect(corpus.pages.map((page) => page.title)).toEqual(["Guide"]);
  });

  it("names the file and line of a source component that does not parse", async () => {
    const source = await resource();
    const card = join(source.directoryPath, "card.tsx");
    await Promise.all([
      writeFile(card, "export default () => <strong>Card</strong>;\n}\n"),
      writeFile(
        join(source.directoryPath, "guide.mdx"),
        'import Card from "./card.tsx"\n\n# Guide\n\n<Card />\n',
      ),
    ]);

    const corpus = await loadProjectCorpus({
      project: { name: "Tack", root: "/project" },
      resources: [{ sourceRegistrationId: "parse", name: "docs", ...source }],
      issues: [],
    });

    expect(corpus.issues).toMatchObject([
      { code: "document-load", message: expect.stringContaining(`${card}:2: `) },
    ]);
  });

  it("reports the compiler's message when a source component fails to bundle", async () => {
    const source = await resource();
    await Promise.all([
      writeFile(
        join(source.directoryPath, "card.tsx"),
        'import Missing from "tack-reader-fixture-missing-library";\nexport default () => <Missing />;\n',
      ),
      writeFile(
        join(source.directoryPath, "guide.mdx"),
        'import Card from "./card.tsx"\n\n# Guide\n\n<Card />\n',
      ),
    ]);

    const corpus = await loadProjectCorpus({
      project: { name: "Tack", root: "/project" },
      resources: [{ sourceRegistrationId: "bundle", name: "docs", ...source }],
      issues: [],
    });

    expect(corpus.pages).toEqual([]);
    expect(corpus.issues).toMatchObject([
      {
        code: "document-load",
        message: expect.stringContaining('Could not resolve "tack-reader-fixture-missing-library"'),
      },
    ]);
  });

  it("rejects a component import that a link resolves outside the registered source", async () => {
    const source = await resource();
    const outside = await resource();
    await writeFile(join(outside.directoryPath, "helper.ts"), "export const helper = 1;\n");
    await Promise.all([
      symlink(join(outside.directoryPath, "helper.ts"), join(source.directoryPath, "helper.ts")),
      writeFile(
        join(source.directoryPath, "card.tsx"),
        'import { helper } from "./helper.ts";\nexport default () => <b>{helper}</b>;\n',
      ),
      writeFile(
        join(source.directoryPath, "guide.mdx"),
        'import Card from "./card.tsx"\n\n# Guide\n\n<Card />\n',
      ),
    ]);

    const corpus = await loadProjectCorpus({
      project: { name: "Tack", root: "/project" },
      resources: [{ sourceRegistrationId: "linked", name: "docs", ...source }],
      issues: [],
    });

    expect(corpus.pages).toEqual([]);
    expect(corpus.issues).toMatchObject([
      {
        code: "document-load",
        message: `${join(source.directoryPath, "guide.mdx")}:1: imported source ./card.tsx cannot be used: ${join(source.directoryPath, "card.tsx")}: imported source ./helper.ts resolves outside the registered source.`,
      },
    ]);
  });

  it("leaves a page that does not parse out of the failed imports", async () => {
    const source = await resource();
    await writeFile(join(source.directoryPath, "unclosed.mdx"), "# Unclosed\n\n<Note>\n");
    const entry = { sourceRegistrationId: "imports", name: "docs", ...source };

    expect(await checkReaderResource(entry)).toEqual({ failedImports: [], importsChecked: true });
  });

  it("loads every page it can read when the payload package is not installed", async () => {
    const source = await resource();
    await seedFiles(source.sourcePath, {
      "tack.yaml": stringify({
        version: 1,
        docs: [{ name: "docs", path: "docs", reader: { components: { module: "broken.tsx" } } }],
      }),
      "broken.tsx": "export const components = {{{;\n",
      "docs/guide.mdx": '# Guide\n\nimport { x } from "tack-missing-package"\n',
      "docs/gone.mdx": '# Gone\n\nimport { x } from "./gone.ts"\n',
    });
    const entry = {
      sourceRegistrationId: "imports",
      name: "docs",
      ...source,
      readerConfig: { kind: "source" as const, path: join(source.sourcePath, "tack.yaml") },
    };
    const input = { project: { name: "Tack", root: "/project" }, resources: [entry], issues: [] };
    const packages = vi.spyOn(readerPackages, "loader").mockReturnValue(undefined);
    try {
      const corpus = await loadProjectCorpus(input);

      // A missing file needs no package to be seen.
      expect(corpus.pages.map(({ title }) => title)).toEqual(["Guide"]);
      expect(corpus.issues.map(({ path }) => path)).toEqual([
        join(source.directoryPath, "gone.mdx"),
      ]);
      expect(await checkReaderResource(entry)).toMatchObject({ importsChecked: false });
    } finally {
      packages.mockRestore();
    }
    expect((await loadProjectCorpus(input)).pages).toEqual([]);
  });

  it.each<{
    name: string;
    imported: string;
    files?: Record<string, string>;
    file?: string;
    line?: number;
    reason: string;
  }>([
    {
      name: "a file that is missing",
      imported: 'import { helper } from "./gone.ts"',
      reason:
        "imported source ./gone.ts cannot be read. Install dependencies explicitly or fix the relative import.",
    },
    {
      name: "a file that is missing, for its side effects",
      imported: 'import "./gone.css"',
      reason:
        "imported source ./gone.css cannot be read. Install dependencies explicitly or fix the relative import.",
    },
    {
      name: "an absolute path",
      imported: 'import { helper } from "/elsewhere/helper.ts"',
      reason: "imported source /elsewhere/helper.ts must stay relative to the registered source.",
    },
    {
      name: "a package that is not installed",
      imported: 'import { helper } from "tack-missing-package"',
      reason: "imported package tack-missing-package cannot be resolved from its source.",
    },
    {
      name: "a module that imports a missing file",
      imported: 'import { helper } from "./helper.ts"',
      files: { "helper.ts": 'export { helper } from "./gone.ts";\n' },
      reason:
        "imported source ./helper.ts cannot be used: DOCS/helper.ts: imported source ./gone.ts cannot be read.",
    },
    {
      name: "a module that does not compile",
      imported: 'import { helper } from "./helper.ts"',
      files: { "helper.ts": "export const helper = {{{;\n" },
      reason:
        'imported source ./helper.ts cannot be used: DOCS/helper.ts:1: Expected identifier but found "{"',
    },
    {
      name: "a fragment that does not parse",
      imported: 'import Part from "./part.mdx"',
      files: { "part.mdx": "<Unclosed>\n" },
      reason:
        "imported source ./part.mdx cannot be used: DOCS/part.mdx: cannot parse authored MDX: Expected a closing tag for `<Unclosed>` (1:1-1:11)",
    },
    {
      name: "a fragment that imports a package that is not installed",
      imported: 'import Part from "./part.mdx"',
      files: { "part.mdx": 'Text.\n\nimport { x } from "tack-missing-package"\n' },
      file: "part.mdx",
      line: 3,
      reason: "imported package tack-missing-package cannot be resolved from its source.",
    },
    {
      name: "a package that is not installed and, first to fail, a file that is missing",
      imported: 'import "tack-missing-package"\nimport "./gone.css"',
      reason:
        "imported source ./gone.css cannot be read. Install dependencies explicitly or fix the relative import.",
      line: 4,
    },
  ])("skips alone a page that imports $name", async (row) => {
    const source = await resource();
    const page = join(source.directoryPath, "guide.mdx");
    // A fragment of the row is no page of its own: the content leaves it out.
    const fragments = Object.keys(row.files ?? {}).filter((name) => name.endsWith(".mdx"));
    const configPath = join(source.sourcePath, "tack.yaml");
    await seedFiles(source.sourcePath, {
      "tack.yaml": stringify({
        version: 1,
        docs: [
          {
            name: "docs",
            path: "docs",
            reader: { content: [{ root: "docs", exclude: fragments }] },
          },
        ],
      }),
      "docs/guide.mdx": `# Guide\n\n${row.imported}\n`,
      "docs/healthy.md": "# Healthy\n",
      ...Object.fromEntries(
        Object.entries(row.files ?? {}).map(([name, text]) => [`docs/${name}`, text]),
      ),
    });

    const corpus = await loadProjectCorpus({
      project: { name: "Tack", root: "/project" },
      resources: [
        {
          sourceRegistrationId: "imports",
          name: "docs",
          ...source,
          readerConfig: { kind: "source", path: configPath },
        },
      ],
      issues: [],
    });

    const place = `${join(source.directoryPath, row.file ?? "guide.mdx")}:${row.line ?? 3}`;
    const reason = row.reason.replace("DOCS", source.directoryPath);
    expect(corpus.pages.map(({ title }) => title)).toEqual(["Healthy"]);
    expect(corpus.issues).toEqual([
      {
        resource: { sourceRegistrationId: "imports", name: "docs" },
        sourcePath: source.sourcePath,
        code: "document-load",
        path: page,
        message: `${row.file === undefined ? "" : `${page}: `}${place}: ${reason}`,
      },
    ]);
  });

  it("rejects a docs directory that a link resolves outside the registered source", async () => {
    const source = await resource();
    const outside = await resource();
    const linked = join(source.sourcePath, "linked-docs");
    await symlink(outside.directoryPath, linked);

    const corpus = await loadProjectCorpus({
      project: { name: "Tack", root: "/project" },
      resources: [
        {
          sourceRegistrationId: "linked",
          name: "docs",
          sourcePath: source.sourcePath,
          directoryPath: linked,
        },
      ],
      issues: [],
    });

    expect(corpus.issues).toMatchObject([
      {
        code: "resource-load",
        message: "docs: docs directory resolves outside the registered source.",
      },
    ]);
  });

  it("keeps the archive folders of reader settings inside the docs resource", async () => {
    const entry = await resource();
    await mkdir(join(entry.sourcePath, "outside"));
    const configPath = join(entry.sourcePath, "tack.yaml");
    const reader = { content: [{ root: "docs" }], navigation: { archive: ["outside"] } };
    await writeFile(
      configPath,
      stringify({ version: 1, docs: [{ name: "docs-a", path: "docs", reader }] }),
    );

    const corpus = await loadProjectCorpus({
      project: { name: "Tack", root: "/project" },
      resources: [
        {
          sourceRegistrationId: "source-a",
          name: "docs-a",
          ...entry,
          readerConfig: { kind: "source", path: configPath },
        },
      ],
      issues: [],
    });

    expect(corpus.pages).toEqual([]);
    expect(corpus.issues[0]?.message).toBe(
      `docs-a: reader settings archive folders must stay inside the docs resource ${entry.directoryPath}.`,
    );
  });
});

describe("parsing a project corpus", () => {
  const texts = {
    "guide.md": "# Guide\n\nPlain prose.\n",
    "icons.mdx":
      '# Icons\n\nimport Shared from "./shared.mdx"\n\n<Icon name="house" />\n\n<Callout icon="rocket" kind="note">Go</Callout>\n\n<Shared />\n',
    "shared.mdx": "Shared fragment.\n",
  };

  async function parsedCorpus() {
    const docs = await resource();
    await Promise.all(
      Object.entries(texts).map(([name, text]) => writeFile(join(docs.directoryPath, name), text)),
    );
    const input = {
      project: { name: "Tack", root: docs.sourcePath },
      resources: [{ sourceRegistrationId: "source-a", name: "docs-a", ...docs }],
      issues: [],
    } satisfies ReaderProjectInput;
    // Every remark parser of the reader is a unified processor, so this counts each full parse.
    const parse = vi.spyOn(Object.getPrototypeOf(unified), "parse");
    const parses = () =>
      Object.fromEntries(
        Object.entries(texts).map(([name, text]) => [
          name,
          parse.mock.calls.filter(([value]) => value === text).length,
        ]),
      );
    return { docs, input, parse, parses };
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** What serving a corpus builds from it: the icons to bundle, the boot and the page stamps. */
  async function serve(
    corpus: ReaderProjectCorpus,
    loader: CorpusLoader,
    input: ReaderProjectInput,
  ) {
    const facts = (page: ReaderPage) => loader.factsFor(page);
    const names = await corpusIconNames(corpus, (page) => facts(page).icons);
    const boot = readerBoot({
      checksOf: (page) => facts(page).checks,
      input,
      corpus,
      generation: "one",
      token: "session",
      checkout: null,
    });
    const cache = await testFolder();
    await writeStamps(cache, corpus.pages, new Map(), (page) => facts(page).links);
    return { names, boot };
  }

  it("parses each page once from its load through the icons, the checks and the stamps", async () => {
    const { input, parses } = await parsedCorpus();
    const loader = createCorpusLoader();

    const corpus = await loadProjectCorpus(input, { loader });
    const { names, boot } = await serve(corpus, loader, input);

    expect(corpus.pages.map((page) => page.relativePath)).toEqual(Object.keys(texts));
    expect(names).toEqual(["house", "rocket"]);
    expect(boot.iconIssues).toEqual([]);
    expect(boot.componentIssues).toEqual([]);
    expect(parses()).toEqual({ "guide.md": 1, "icons.mdx": 1, "shared.mdx": 1 });
  });

  it("reloads and serves without parsing again, but a page that came back", async () => {
    const { docs, input, parse, parses } = await parsedCorpus();
    const guide = join(docs.directoryPath, "guide.md");
    const loader = createCorpusLoader();
    await loadProjectCorpus(input, { loader });
    await rm(guide);
    await loadProjectCorpus(input, { loader });
    await writeFile(guide, texts["guide.md"]);
    parse.mockClear();

    const corpus = await loadProjectCorpus(input, { loader });
    await serve(corpus, loader, input);

    expect(corpus.pages).toHaveLength(3);
    expect(parses()).toEqual({ "guide.md": 1, "icons.mdx": 0, "shared.mdx": 0 });
  });

  it("starts a new session from the stored facts and serves it without parsing", async () => {
    const { docs, input, parse, parses } = await parsedCorpus();
    const folder = join(docs.sourcePath, ".store");
    const first = fileCorpusStore(folder);
    await loadProjectCorpus(input, { loader: createCorpusLoader({ store: first }) });
    await first.flush();
    parse.mockClear();

    const loader = createCorpusLoader({ store: fileCorpusStore(folder) });
    const corpus = await loadProjectCorpus(input, { loader });
    const { names } = await serve(corpus, loader, input);

    expect(corpus.pages).toHaveLength(3);
    expect(names).toEqual(["house", "rocket"]);
    expect(parses()).toEqual({ "guide.md": 0, "icons.mdx": 0, "shared.mdx": 0 });
  });

  it("searches from the facts a session kept, without parsing or writing", async () => {
    const { docs, input, parse, parses } = await parsedCorpus();
    const cacheDirectory = join(docs.sourcePath, ".cache");
    const buildCache = buildCacheOf(cacheDirectory);
    await claimBuildCache(buildCache, readerCacheKey());
    const session = fileCorpusStore(buildCache);
    const served = await loadProjectCorpus(input, {
      loader: createCorpusLoader({ store: session }),
    });
    await session.flush();
    const kept = await folderBytes(cacheDirectory);
    parse.mockClear();

    const searched = await Effect.runPromise(loadProjectForSearch(input, cacheDirectory));

    expect(searched).toStrictEqual(served);
    expect(parses()).toEqual({ "guide.md": 0, "icons.mdx": 0, "shared.mdx": 0 });
    expect(await folderBytes(cacheDirectory)).toEqual(kept);
  });

  it("checks the imports of a page it reuses, and never keeps the answer", async () => {
    const { docs, input, parse } = await parsedCorpus();
    const cacheDirectory = join(docs.sourcePath, ".cache");
    await claimBuildCache(buildCacheOf(cacheDirectory), readerCacheKey());
    const session = fileCorpusStore(buildCacheOf(cacheDirectory));
    const loader = createCorpusLoader({ store: session });
    await seedFiles(docs.directoryPath, {
      "guide.md": "# Guide\n",
      "packaged.mdx": 'import { a } from "tack-late-package"\n\n# Packaged\n',
    });
    const packaged = join(docs.directoryPath, "packaged.mdx");
    const skipped = async () =>
      (await Effect.runPromise(loadProjectForSearch(input, cacheDirectory))).issues.map(
        ({ path }) => path,
      );

    const served = await loadProjectCorpus(input, { loader });
    await session.flush();
    parse.mockClear();
    expect(served.issues.map(({ path }) => path)).toEqual([packaged]);
    expect(await skipped()).toEqual([packaged]);

    await seedFiles(docs.sourcePath, {
      "node_modules/tack-late-package/package.json": JSON.stringify({
        name: "tack-late-package",
        main: "index.js",
      }),
      "node_modules/tack-late-package/index.js": "export const a = 1;\n",
    });
    expect((await loadProjectCorpus(input, { loader })).issues).toEqual([]);
    expect(await skipped()).toEqual([]);
    expect(parse).not.toHaveBeenCalled();
  });

  it("parses every page on each load without a loader", async () => {
    const { input, parse, parses } = await parsedCorpus();
    await loadProjectCorpus(input);
    parse.mockClear();

    await loadProjectCorpus(input);

    expect(parses()).toEqual({ "guide.md": 1, "icons.mdx": 1, "shared.mdx": 1 });
  });
});
