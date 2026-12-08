import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { stringify } from "yaml";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadProjectCorpus } from "../project-corpus.ts";
import type { ReaderDocument, ReaderProjectInput } from "../types.ts";
import { factsOf } from "./facts.ts";
import { createCorpusLoader, type Analyze, type CorpusLoader } from "./loader.ts";

let root: string;

/** Writes a file of the source, its folders included. */
const put = async (name: string, text: string) => {
  await mkdir(dirname(join(root, name)), { recursive: true });
  await writeFile(join(root, name), text);
};

/** The source's reader settings, with `changes` over the defaults this matrix starts from. */
const readerSettings = (changes: Record<string, unknown> = {}) =>
  stringify({
    version: 1,
    docs: [
      {
        name: "docs-a",
        path: "docs",
        reader: {
          content: [{ root: "docs", include: ["**/*.mdx"], exclude: ["parts/**"] }],
          metadata: { types: ["guide"], statuses: ["draft"] },
          ...changes,
        },
      },
    ],
  });

/** A document with a status, so the status vocabulary decides whether it is accepted. */
const other = "---\ntitle: Other\nstatus: draft\n---\n\nOther text.\n";

const page = [
  "---",
  "title: Page",
  "type: guide",
  "---",
  "",
  'import { steps } from "./parts/steps.ts"',
  'import { choice } from "./parts/maybe"',
  'import Fragment from "./parts/fragment.mdx"',
  'import Custom from "./parts/custom.tsx"',
  "",
  "<Walkthrough steps={steps} />",
  "",
  "<Table rows={choice} />",
  "",
  "<Fragment />",
  "",
  "<Custom />",
  "",
].join("\n");

beforeEach(async () => {
  registration = "source-a";
  root = await realpath(await mkdtemp(join(tmpdir(), "tack-corpus-loader-")));
  await put("tack.yaml", readerSettings());
  await put("docs/page.mdx", page);
  await put("docs/other.mdx", other);
  await put(
    "docs/linked.mdx",
    '---\ntitle: Linked\n---\n\nimport { rows } from "./parts/link.ts"\n\n<Table rows={rows} />\n',
  );
  await put(
    "docs/parts/steps.ts",
    'import { more } from "./more.ts";\nexport const steps = more;\n',
  );
  await put("docs/parts/more.ts", 'export const more = [{ title: "Step" }];\n');
  await put("docs/parts/maybe.tsx", 'export const choice = [{ label: "From tsx" }];\n');
  await put(
    "docs/parts/fragment.mdx",
    'import Inner from "./inner.mdx"\n\nFragment.\n\n<Inner />\n',
  );
  await put("docs/parts/inner.mdx", "Inner.\n");
  await put(
    "docs/parts/custom.tsx",
    "export default () => <div />;\n\nexport const readerReadable = `Custom readable`;\n",
  );
  await put("docs/parts/a.ts", 'export const rows = [{ label: "Same" }];\n');
  await put("docs/parts/b.ts", 'export const rows = [{ label: "Same" }];\n');
  await symlink(join(root, "docs/parts/a.ts"), join(root, "docs/parts/link.ts"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** The registration the source is loaded under; a mutation may register it again. */
let registration = "source-a";

const input = (): ReaderProjectInput => ({
  project: { name: "Tack", root },
  resources: [
    {
      sourceRegistrationId: registration,
      name: "docs-a",
      sourcePath: root,
      directoryPath: join(root, "docs"),
      readerConfig: { kind: "source", path: join(root, "tack.yaml") },
    },
  ],
  issues: [],
});

/** What a session's loader serves, and what a load that reuses nothing serves. */
const loads = async (loader: CorpusLoader) => ({
  reused: await loadProjectCorpus(input(), { loader, renderModules: "skip" }),
  fresh: await loadProjectCorpus(input(), { renderModules: "skip" }),
});

/** Each change a saved file can bring to a session's corpus. */
const mutations: ReadonlyArray<readonly [string, () => Promise<unknown>]> = [
  ["an edited document", () => put("docs/other.mdx", "---\ntitle: Other\n---\n\nEdited.\n")],
  ["an edited data module", () => put("docs/parts/steps.ts", "export const steps = [];\n")],
  [
    "an edited module a data module imports",
    () => put("docs/parts/more.ts", 'export const more = [{ title: "Edited" }];\n'),
  ],
  ["an edited fragment", () => put("docs/parts/fragment.mdx", "Edited fragment.\n")],
  ["an edited nested fragment", () => put("docs/parts/inner.mdx", "Edited inner.\n")],
  [
    "an edited custom readable",
    () =>
      put(
        "docs/parts/custom.tsx",
        "export default () => <div />;\n\nexport const readerReadable = `Edited`;\n",
      ),
  ],
  ["an added document", () => put("docs/added.mdx", "---\ntitle: Added\n---\n\nNew.\n")],
  ["a deleted document", () => rm(join(root, "docs/other.mdx"))],
  [
    "a renamed document",
    () => rename(join(root, "docs/other.mdx"), join(root, "docs/renamed.mdx")),
  ],
  [
    "a file at a path an import probed first",
    () => put("docs/parts/maybe.ts", 'export const choice = [{ label: "From ts" }];\n'),
  ],
  ["a deleted import", () => rm(join(root, "docs/parts/maybe.tsx"))],
  [
    "a link pointed at another file with the same text",
    async () => {
      await rm(join(root, "docs/parts/link.ts"));
      await symlink(join(root, "docs/parts/b.ts"), join(root, "docs/parts/link.ts"));
    },
  ],
  [
    "a changed type vocabulary",
    () => put("tack.yaml", readerSettings({ metadata: { types: ["note"], statuses: ["draft"] } })),
  ],
  [
    "a changed status vocabulary",
    () => put("tack.yaml", readerSettings({ metadata: { types: ["guide"], statuses: ["final"] } })),
  ],
  [
    "the source registered again under another name",
    async () => {
      registration = "source-b";
    },
  ],
  [
    "a document whose frontmatter breaks",
    () => put("docs/other.mdx", "---\ntitle: [Other\n---\n\nOther text.\n"),
  ],
  ["a source nested inside the docs", () => put("docs/nested/tack.yaml", "version: 1\n")],
  [
    "a changed include",
    () =>
      put(
        "tack.yaml",
        readerSettings({ content: [{ root: "docs", include: ["page.mdx"], exclude: [] }] }),
      ),
  ],
  ["broken reader settings", () => put("tack.yaml", "docs: [\n")],
];

describe("a session's corpus loader", () => {
  it.each(mutations)("serves what a fresh load serves after %s", async (_, mutate) => {
    const loader = createCorpusLoader();
    await loads(loader);

    await mutate();
    const after = await loads(loader);

    expect(after.reused).toStrictEqual(after.fresh);
  });

  it("serves the fresh corpus again once broken reader settings are fixed", async () => {
    const loader = createCorpusLoader();
    await loads(loader);
    await put("tack.yaml", "docs: [\n");
    await loads(loader);
    await put("tack.yaml", readerSettings());

    const fixed = await loads(loader);

    expect(fixed.reused).toStrictEqual(fixed.fresh);
    expect(fixed.reused.documents).toHaveLength(3);
  });

  it("serves a broken document again once it is fixed", async () => {
    const loader = createCorpusLoader();
    await loads(loader);
    await put("docs/other.mdx", "---\ntitle: [Other\n---\n\nOther text.\n");
    const broken = await loads(loader);
    await put("docs/other.mdx", other);

    const fixed = await loads(loader);

    expect(broken.reused.documents).toHaveLength(2);
    expect(fixed.reused).toStrictEqual(fixed.fresh);
    expect(fixed.reused.documents).toHaveLength(3);
  });

  it("keeps what a load still running asked for when another load ends first", async () => {
    const loader = createCorpusLoader();
    const first = join(root, "docs/page.mdx");
    const second = join(root, "docs/other.mdx");
    const runs = new Map<string, number>();
    const analyze =
      (path: string): Analyze =>
      async () => {
        runs.set(path, (runs.get(path) ?? 0) + 1);
        return analyzedAt(path, path, await readFile(path, "utf8"));
      };
    const gate = Promise.withResolvers<void>();
    const running = loader.load(async (load) => {
      await load.document("key", first, analyze(first));
      await gate.promise;
    });

    await loader.load((load) => load.document("key", second, analyze(second)));
    gate.resolve();
    await running;
    await loader.load((load) => load.document("key", first, analyze(first)));

    expect(runs.get(first)).toBe(1);
  });

  it("reuses each document nothing changed for, and analyzes again only the changed one", async () => {
    const loader = createCorpusLoader();
    const before = (await loads(loader)).reused.documents;
    await put("docs/parts/inner.mdx", "Edited inner.\n");

    const after = (await loads(loader)).reused.documents;
    const byPath = (documents: readonly ReaderDocument[], name: string) =>
      documents.find((document) => document.path === join(root, "docs", name));

    expect(byPath(after, "other.mdx")).toBe(byPath(before, "other.mdx"));
    expect(byPath(after, "linked.mdx")).toBe(byPath(before, "linked.mdx"));
    expect(byPath(after, "page.mdx")).not.toBe(byPath(before, "page.mdx"));
  });

  it("gives the facts of each document it returned, and refuses any other", async () => {
    const loader = createCorpusLoader();
    const { reused, fresh } = await loads(loader);
    const [first] = reused.documents;
    if (first === undefined) throw new Error("Expected a document");

    expect(loader.factsFor(first).title).toBe(first.title);
    expect(() => loader.factsFor(fresh.documents[0] ?? first)).toThrow(
      /did not load this document/,
    );
  });
});

/** An analysis's result for a document of no blocks at `path`, titled `title`. */
const analyzedAt = (path: string, title: string, source: string) => {
  const document: ReaderDocument = {
    id: path,
    path,
    relativePath: "page.mdx",
    route: "/page",
    title,
    metadata: { title, tags: [] },
    blocks: [],
    imports: [],
    searchText: title,
    source,
  };
  const served = { links: [], icons: [], checks: { icons: [], components: [] } };
  return { document, facts: factsOf(document, [], served), source };
};

describe("one analysis's reads", () => {
  it("reads a path once, so a file two imports reach gives one text", async () => {
    const path = join(root, "docs/parts/inner.mdx");
    const texts: Array<string | undefined> = [];
    const analyze: Analyze = async (reads) => {
      texts.push((await reads.probe(path))?.text);
      await writeFile(path, "Changed between the two reads.\n");
      texts.push((await reads.probe(path))?.text);
      return analyzedAt(path, "Inner", "");
    };

    await createCorpusLoader().load((load) => load.document("key", path, analyze));

    expect(texts).toEqual(["Inner.\n", "Inner.\n"]);
  });
});

describe("the verify option", () => {
  /**
   * An analysis whose document differs on each run when it drifts, as a missed dependency would
   * make it, and is the same on each run otherwise.
   */
  const analysis = (path: string, drifts: boolean): Analyze => {
    let runs = 0;
    return async () => {
      runs += 1;
      return analyzedAt(
        path,
        drifts === true ? `Run ${runs}` : "Run 1",
        await readFile(path, "utf8"),
      );
    };
  };

  it("logs a fresh analysis that fails, and still serves the reused document", async () => {
    const path = join(root, "docs/other.mdx");
    const reported: string[] = [];
    const loader = createCorpusLoader({ verify: (message) => reported.push(message) });
    let runs = 0;
    const analyze: Analyze = async () => {
      runs += 1;
      if (runs > 1) throw new Error("Analysis failed");
      return analyzedAt(path, "Other", await readFile(path, "utf8"));
    };

    await loader.load((load) => load.document("key", path, analyze));
    const reused = await loader.load((load) => load.document("key", path, analyze));

    expect(reused).toMatchObject({ title: "Other" });
    expect(reported).toEqual([expect.stringContaining("Analysis failed")]);
  });

  it.each([
    { verify: true, drifts: true, messages: 1 },
    { verify: true, drifts: false, messages: 0 },
    { verify: false, drifts: true, messages: 0 },
  ])(
    "reports a reused document only when a fresh analysis differs (verify $verify, drifts $drifts)",
    async ({ verify, drifts, messages }) => {
      const path = join(root, "docs/other.mdx");
      const reported: string[] = [];
      const loader = createCorpusLoader(
        verify === true ? { verify: (message) => reported.push(message) } : {},
      );
      const analyze = analysis(path, drifts);

      await loader.load((load) => load.document("key", path, analyze));
      const reused = await loader.load((load) => load.document("key", path, analyze));

      expect(reused).toMatchObject({ title: "Run 1" });
      expect(reported).toEqual(
        Array.from({ length: messages }, () => expect.stringContaining("other.mdx")),
      );
    },
  );
});
