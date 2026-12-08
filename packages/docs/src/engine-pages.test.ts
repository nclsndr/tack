import { describe, expect, it } from "vitest";
import { pagesModule, readerServes } from "./engine-pages.ts";
import { resourceIdentity } from "./resource.ts";
import type {
  ReaderDocument,
  ReaderProjectCorpus,
  ReaderProjectInput,
  ReaderResource,
  ReaderSettings,
} from "./types.ts";

const resource = (name: string, sourcePath: string): ReaderResource => ({
  sourceRegistrationId: name,
  name: "docs",
  sourcePath,
  directoryPath: `${sourcePath}/docs`,
  readerConfig: { kind: "source", path: "tack.yaml" },
});
const handbook = resource("handbook", "/Users/ada/handbook");
const notes = resource("notes", "/Users/ada/notes");

const document = (
  path: string,
  cited: { contributors?: string[]; implementations?: string[] } = {},
) =>
  ({
    id: path,
    path,
    relativePath: path,
    route: `/docs${path}`,
    title: path,
    metadata: { title: path, tags: [] },
    blocks: [
      {
        id: `${path}:1:1`,
        kind: "paragraph",
        readable: "x",
        raw: "x",
        version: "v1",
        source: { path, startLine: 1, endLine: 1 },
        contributors: (cited.contributors ?? []).map((file) => ({
          path: file,
          startLine: 1,
          endLine: 1,
        })),
        ...(cited.implementations === undefined
          ? {}
          : {
              implementations: cited.implementations.map((file) => ({
                path: file,
                startLine: 1,
                endLine: 1,
              })),
            }),
      },
    ],
    imports: [],
    searchText: "x",
    source: "x",
  }) satisfies ReaderDocument;

const settings = (navigation: string): ReaderSettings => ({
  sourceRoot: handbook.sourcePath,
  settingsPath: `${handbook.sourcePath}/tack.yaml`,
  content: [],
  navigation: { module: navigation },
  layouts: {},
  components: {},
  metadata: { types: [], statuses: [] },
});

describe("pagesModule", () => {
  const corpus: ReaderProjectCorpus = {
    documents: [document("/Users/ada/handbook/docs/a.md"), document("/Users/ada/notes/docs/b.mdx")],
    resources: [
      {
        resource: handbook,
        documents: [],
        issues: [],
        settings: settings("/Users/ada/handbook/navigation.tsx"),
      },
      { resource: notes, documents: [], issues: [] },
    ],
    issues: [],
    complete: true,
  };
  const source = pagesModule(corpus);

  it("makes each document a page of its own, loaded on first opening", () => {
    expect(source).toContain(
      '"/Users/ada/handbook/docs/a.md": () => import("/Users/ada/handbook/docs/a.md")',
    );
    expect(source).toContain(
      '"/Users/ada/notes/docs/b.mdx": () => import("/Users/ada/notes/docs/b.mdx")',
    );
  });

  it("loads the source modules of a resource that declares them, and of no other", () => {
    expect(source).toContain(
      `${JSON.stringify(resourceIdentity(handbook))}: async () => { const [navigation, layouts, components] = await Promise.all([import("/Users/ada/handbook/navigation.tsx"), Promise.resolve({}), Promise.resolve({})]);`,
    );
    expect(source).not.toContain(JSON.stringify(resourceIdentity(notes)));
  });

  it("publishes the registry again on each hot update", () => {
    expect(source).toContain("publish({\n  pages,\n  icons,");
    expect(source).toContain("import.meta.webpackHot.accept()");
  });
});

describe("readerServes", () => {
  const input: ReaderProjectInput = {
    project: { name: "app", root: "/Users/ada/app" },
    resources: [{ ...handbook, sourcePath: "/Users/ada/app/handbook" }],
    issues: [],
  };
  const documents = [
    document("/Users/ada/app/handbook/a.md", {
      contributors: ["/Users/ada/app/lib/fragment.mdx"],
      implementations: ["/Users/ada/app/kit/chart.tsx"],
    }),
  ];

  it.each([
    ["a file of a resource", "/Users/ada/app/handbook/a.md", true],
    ["a file a block cites outside every resource", "/Users/ada/app/lib/fragment.mdx", true],
    ["a component a block is implemented by", "/Users/ada/app/kit/chart.tsx", true],
    ["a dependency inside a resource", "/Users/ada/app/handbook/node_modules/x/index.js", false],
    ["Git's own files", "/Users/ada/app/handbook/.git/index", false],
    ["a cache inside a resource", "/Users/ada/app/handbook/.cache/page.json", false],
    ["another file of the project", "/Users/ada/app/src/main.ts", false],
    ["a file outside the project", "/Users/ada/elsewhere/a.md", false],
  ])("reads a save of %s ($1) as served: $2", (_case, path, expected) => {
    expect(readerServes(path, input, documents)).toBe(expected);
  });
});
