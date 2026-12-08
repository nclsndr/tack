import { checksOf } from "../source.test-support.ts";
import { join } from "node:path";
import { Schema } from "effect";
import { beforeAll, describe, expect, it } from "vitest";
import type { PageQuestion } from "../authoring/questions.ts";
import { readerBoot } from "../boot.ts";
import { generatedCorpus } from "../generated-corpus.test-support.ts";
import { loadProjectCorpus } from "../project-corpus.ts";
import type {
  ReaderDocument,
  ReaderResourceIssue,
  SourceBlock,
  SourceReference,
} from "../types.ts";
import {
  BootDeltaSchema,
  ReaderBootSchema,
  ReaderDocumentSchema,
  type ReaderBoot,
} from "./boot.ts";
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

/** A document with every field the type allows, so a field the Schema leaves out shows. */
const document = {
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
} satisfies Required<ReaderDocument>;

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
  documents: [document],
  revision: "r1",
  token: "token",
  reviews: true,
  metadata: { types: ["how-to"], statuses: ["draft"], tags: ["setup"] },
  archive: ["app:docs:old"],
  issues: [issue],
  iconIssues: [
    {
      path: document.path,
      line: 4,
      name: "rocket-ship",
      message: "No icon is named rocket-ship.",
      suggestions: ["rocket"],
    },
  ],
  componentIssues: [
    { path: document.path, line: 5, component: "Callout", message: "Callout needs a kind." },
  ],
  complete: false,
} satisfies Required<ReaderBoot>;

/** A value as the browser receives it: through JSON. */
const wire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe("the reader payload Schemas", () => {
  it("cover every field of the boot, its documents and a delta, so a decode drops nothing", () => {
    const { documents, ...fields } = boot;
    const delta = { since: "r0", revision: "r1", boot: fields, order: [document.path], documents };

    expect(Schema.decodeUnknownSync(ReaderBootSchema)(wire(boot))).toEqual(boot);
    expect(Schema.decodeUnknownSync(BootDeltaSchema)(wire(delta))).toEqual(delta);
  });

  describe("on what the engine sends", () => {
    let served: ReaderBoot;

    beforeAll(async () => {
      const input = await generatedCorpus(3);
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
    });

    it("accepts the boot, its slim form, one document and a delta", () => {
      const next = { ...served, revision: "r2", documents: served.documents.slice(1) };

      expect(served.issues).not.toEqual([]);
      expect(Schema.is(ReaderBootSchema)(wire(served))).toBe(true);
      expect(Schema.is(ReaderBootSchema)(wire(slimBoot(served)))).toBe(true);
      expect(Schema.is(ReaderDocumentSchema)(wire(served.documents[0]))).toBe(true);
      expect(Schema.is(BootDeltaSchema)(wire(bootDelta(served, next)))).toBe(true);
    });
  });

  it.each([
    ["a boot without a revision", ReaderBootSchema, { ...boot, revision: undefined }],
    ["a boot whose documents are not a list", ReaderBootSchema, { ...boot, documents: {} }],
    ["a boot whose checkout is unknown", ReaderBootSchema, { ...boot, checkout: { kind: "tag" } }],
    ["a document without a path", ReaderDocumentSchema, { ...document, path: undefined }],
    ["a document whose blocks are not a list", ReaderDocumentSchema, { ...document, blocks: "" }],
    [
      "a document with a block without a version",
      ReaderDocumentSchema,
      { ...document, blocks: [{ ...block, version: undefined }] },
    ],
    [
      "a delta whose order is not a list",
      BootDeltaSchema,
      { since: "r0", revision: "r1", boot, order: "a.md", documents: [] },
    ],
    [
      "a delta without a boot",
      BootDeltaSchema,
      { since: "r0", revision: "r1", boot: null, documents: [] },
    ],
    ["a delta without documents", BootDeltaSchema, { since: "r0", revision: "r1", boot }],
    ["a value that is no object", BootDeltaSchema, "delta"],
  ] as const)("refuse %s", (_case, schema, value) => {
    expect(Schema.is(schema)(wire(value))).toBe(false);
  });
});
