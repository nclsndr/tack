import { checksOf } from "../source.test-support.ts";
import { join } from "node:path";
import { Schema } from "effect";
import { beforeAll, describe, expect, it } from "vitest";
import { scratchFolder } from "@tackup/test-kit/folders";
import type { PageQuestion } from "../authoring/questions.ts";
import { readerBoot } from "../boot.ts";
import { generatedCorpus } from "../generated-corpus.test-support.ts";
import { loadProjectCorpus } from "../project-corpus.ts";
import type { ReaderPage, ReaderResourceIssue, SourceBlock, SourceReference } from "../types.ts";
import { BootDeltaSchema, ReaderBootSchema, ReaderPageSchema, type ReaderBoot } from "./boot.ts";
import { bootDelta } from "./delta.ts";
import { slimBoot } from "./slim.ts";

const reference = {
  path: "/Users/ada/app/docs/guide.mdx",
  startLine: 3,
  endLine: 9,
  kind: "fragment",
} satisfies Required<SourceReference>;

const block = {
  id: "guide:3:1",
  kind: "paragraph",
  readable: "Install the app.",
  raw: "Install the app.",
  version: "v1",
  source: reference,
  contributors: [reference],
  implementations: [{ ...reference, kind: "implementation" }],
} satisfies Required<SourceBlock>;

const question = {
  id: "plan",
  number: "1",
  title: "Which plan?",
  multiple: false,
  context: "Both ship this week.",
  options: [{ letter: "a", value: "small", label: "Small", recommended: true }],
  line: 12,
  version: "q1",
} satisfies Required<PageQuestion>;

/** A page with every field the type allows, so a field the Schema leaves out shows. */
const page = {
  id: "guide",
  path: "/Users/ada/app/docs/guide.mdx",
  relativePath: "guide.mdx",
  route: "/docs/app/guide",
  title: "Guide",
  metadata: { title: "Guide", type: "how-to", status: "draft", tags: ["setup"], layout: "wide" },
  blocks: [block],
  imports: [{ specifier: "./chart.tsx", identifiers: ["Chart"], source: reference }],
  questions: [question],
  searchText: "Guide Install the app.",
  source: "# Guide\n\nInstall the app.\n",
  resource: { sourceRegistrationId: "app", name: "docs", sourcePath: "/Users/ada/app" },
} satisfies Required<ReaderPage>;

const issue = {
  resource: { sourceRegistrationId: "app", name: "docs" },
  sourcePath: "/Users/ada/app",
  code: "invalid-reader-settings",
  message: "The reader settings are invalid.",
  path: "/Users/ada/app/docs/guide.mdx",
  invalidSettings: { file: "/Users/ada/app/tack.yaml", keys: ["navigation"] },
} satisfies Required<ReaderResourceIssue>;

/** A boot with every field the type allows. */
const boot = {
  projectRoot: "/Users/ada/app",
  project: { name: "app" },
  resources: [
    {
      sourceRegistrationId: "app",
      name: "docs",
      sourcePath: "/Users/ada/app",
      directoryPath: "/Users/ada/app/docs",
    },
  ],
  checkout: { kind: "detached", commit: "abc1234" },
  version: "0.2.0",
  pages: [page],
  revision: "r1",
  token: "token",
  reviews: true,
  metadata: { types: ["how-to"], statuses: ["draft"], tags: ["setup"] },
  archive: ["app:docs:old"],
  issues: [issue],
  iconIssues: [
    {
      path: page.path,
      line: 4,
      name: "rocket-ship",
      message: "No icon is named rocket-ship.",
      suggestions: ["rocket"],
    },
  ],
  componentIssues: [
    { path: page.path, line: 5, component: "Callout", message: "Callout needs a kind." },
  ],
  metadataIssues: [{ path: page.path, line: 3, message: "title must be text, so it is ignored" }],
  complete: false,
} satisfies Required<ReaderBoot>;

/** A value as the browser receives it: through JSON. */
const wire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe("the reader payload Schemas", () => {
  it("cover every field of the boot, its pages and a delta, so a decode drops nothing", () => {
    const { pages, ...fields } = boot;
    const delta = { since: "r0", revision: "r1", boot: fields, order: [page.path], pages };

    expect(Schema.decodeUnknownSync(ReaderBootSchema)(wire(boot))).toEqual(boot);
    expect(Schema.decodeUnknownSync(BootDeltaSchema)(wire(delta))).toEqual(delta);
  });

  describe("on what the engine sends", () => {
    let served: ReaderBoot;

    beforeAll(async () => {
      const folder = await scratchFolder();
      const input = await generatedCorpus(folder.root, 3);
      const corpus = await loadProjectCorpus({
        ...input,
        resources: [
          ...input.resources,
          { ...input.resources[0]!, name: "gone", directoryPath: join(input.project.root, "gone") },
        ],
      });
      served = readerBoot({
        checksOf,
        input,
        corpus,
        generation: "g1",
        token: "session",
        checkout: null,
      });
      return folder.remove;
    });

    it("accepts the boot, its slim form, one page and a delta", () => {
      const next = { ...served, revision: "r2", pages: served.pages.slice(1) };

      expect(served.issues).not.toEqual([]);
      expect(Schema.is(ReaderBootSchema)(wire(served))).toBe(true);
      expect(Schema.is(ReaderBootSchema)(wire(slimBoot(served)))).toBe(true);
      expect(Schema.is(ReaderPageSchema)(wire(served.pages[0]))).toBe(true);
      expect(Schema.is(BootDeltaSchema)(wire(bootDelta(served, next)))).toBe(true);
    });
  });

  it.each([
    ["a boot without a revision", ReaderBootSchema, { ...boot, revision: undefined }],
    ["a boot whose pages are not a list", ReaderBootSchema, { ...boot, pages: {} }],
    ["a boot whose checkout is unknown", ReaderBootSchema, { ...boot, checkout: { kind: "tag" } }],
    ["a page without a path", ReaderPageSchema, { ...page, path: undefined }],
    ["a page whose blocks are not a list", ReaderPageSchema, { ...page, blocks: "" }],
    [
      "a page with a block without a version",
      ReaderPageSchema,
      { ...page, blocks: [{ ...block, version: undefined }] },
    ],
    [
      "a delta whose order is not a list",
      BootDeltaSchema,
      { since: "r0", revision: "r1", boot, order: "a.md", pages: [] },
    ],
    [
      "a delta without a boot",
      BootDeltaSchema,
      { since: "r0", revision: "r1", boot: null, pages: [] },
    ],
    ["a delta without pages", BootDeltaSchema, { since: "r0", revision: "r1", boot }],
    ["a value that is no object", BootDeltaSchema, "delta"],
  ] as const)("refuse %s", (_case, schema, value) => {
    expect(Schema.is(schema)(wire(value))).toBe(false);
  });
});
