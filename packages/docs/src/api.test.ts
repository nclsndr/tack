import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { analyzePage } from "./source.ts";
import { copyFromCorpus, corpusRevision, editorUrl } from "./api.ts";
import type { ReaderPage, ReaderResourceIssue } from "./types.ts";
const page = analyzePage(
  "/repo/page.mdx",
  "---\ntitle: Reader\n---\n# First\n\nSaved paragraph.\n",
);
describe("copy API", () => {
  it("copies physical authored ranges and readable selected content with state", async () => {
    const block = page.blocks[1]!;
    expect(
      await copyFromCorpus([page], {
        blocks: [{ id: block.id, version: block.version }],
        readable: "Saved",
        mode: "readable",
        state: { step: 2 },
      }),
    ).toContain("/repo/page.mdx:6-6");
    expect(
      await copyFromCorpus([page], {
        blocks: [{ id: block.id, version: block.version }],
        mode: "raw",
      }),
    ).toContain("Saved paragraph.");
  });
  it("uses readable copy when the optional mode is omitted", async () => {
    const block = page.blocks[1]!;
    expect(
      await copyFromCorpus([page], {
        blocks: [{ id: block.id, version: block.version }],
        readable: "Readable default",
      }),
    ).toContain("Readable default");
  });
  it("refuses stale saved content and unknown blocks", async () => {
    await expect(
      copyFromCorpus([page], { blocks: [{ id: page.blocks[0]!.id, version: "old" }] }),
    ).rejects.toThrow("changed");
    await expect(
      copyFromCorpus([page], { blocks: [{ id: "missing", version: "x" }] }),
    ).rejects.toThrow("changed");
  });
  it("validates request data and refuses empty selection", async () => {
    await expect(copyFromCorpus([page], {})).rejects.toThrow();
    await expect(copyFromCorpus([page], { blocks: [] })).rejects.toThrow();
  });
  it("uses the rendered resource context when matching a shared physical block", async () => {
    const privatePage = {
      ...page,
      resource: {
        sourceRegistrationId: "private-source",

        name: "docs",
        sourcePath: "/private/source",
      },
    };
    const sharedPage = {
      ...page,
      resource: {
        sourceRegistrationId: "shared-source",

        name: "docs",
        sourcePath: "/shared/source",
      },
    };
    const block = page.blocks[0]!;
    const output = await copyFromCorpus([privatePage, sharedPage], {
      blocks: [{ id: block.id, version: block.version }],
      mode: "reference",
      resource: sharedPage.resource,
    });
    expect(output).toContain("docs (shared-source)");
    expect(output).not.toContain("docs (private-source)");
  });
  it("changes revision for metadata, source ranges, contributed raw data and the generation", () => {
    const revision = (pages: ReaderPage[], issues: ReaderResourceIssue[] = [], generation = "g") =>
      corpusRevision({ pages, issues }, generation);
    expect(revision([page])).not.toBe(revision([page], [], "other"));
    expect(revision([page])).not.toBe(revision([{ ...page, source: page.source + "\n" }]));
    expect(revision([page])).not.toBe(
      revision([
        { ...page, blocks: page.blocks.map((block) => ({ ...block, version: "changed" })) },
      ]),
    );
    const unavailable = {
      resource: { sourceRegistrationId: "missing-source", name: "docs" },
      sourcePath: "/sources/missing",
      code: "attachment-missing",
      message: "The attached docs resource is unavailable.",
    };
    expect(revision([page], [unavailable])).not.toBe(revision([page]));
    expect(revision([page], [unavailable])).not.toBe(
      revision(
        [page],
        [
          {
            ...unavailable,
            resource: { ...unavailable.resource, sourceRegistrationId: "other-source" },
          },
        ],
      ),
    );
    expect(revision([page], [unavailable])).not.toBe(
      revision([page], [{ ...unavailable, message: "The source moved." }]),
    );
  });
  it("builds an encoded editor URL only for a corpus page", () => {
    expect(editorUrl([page], page.path, 6)).toBe("vscode://file/repo/page.mdx:6");
    expect(() => editorUrl([page], "/elsewhere", 1)).toThrow("declared");
  });
});

it("includes saved imported data and optional implementation context in raw copy", async () => {
  const root = await mkdtemp(join(tmpdir(), "tack-reader-copy-"));
  try {
    const path = join(root, "data.ts");
    await writeFile(path, "export const points = [91, 79];\n");
    const implementation = join(root, "visual.tsx");
    await writeFile(implementation, "export const Visual = () => null;\n");
    const block = page.blocks[0]!;
    const enriched = {
      ...page,
      blocks: [
        {
          ...block,
          contributors: [{ path, startLine: 1, endLine: 1, kind: "data" as const }],
          implementations: [
            { path: implementation, startLine: 1, endLine: 1, kind: "implementation" as const },
          ],
        },
      ],
    };
    const output = await copyFromCorpus([enriched], {
      blocks: [{ id: block.id, version: block.version }],
      mode: "raw",
      includeImplementations: true,
    });
    expect(output).toContain("export const points = [91, 79]");
    expect(output).toContain("export const Visual = () => null;");
    expect(editorUrl([enriched], block.source.path, 0)).toBe("vscode://file/repo/page.mdx:1");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
