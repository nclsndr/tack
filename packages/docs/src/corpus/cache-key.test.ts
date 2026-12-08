import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readerCacheKey, readerCodeDigest } from "./cache-key.ts";

let checkout: string;

const put = async (path: string, text: string) => {
  await mkdir(dirname(join(checkout, path)), { recursive: true });
  await writeFile(join(checkout, path), text);
};

beforeEach(async () => {
  checkout = await mkdtemp(join(tmpdir(), "tack-reader-cache-key-"));
  await put("packages/docs/src/source.ts", "export const analyse = 1;\n");
  await put("packages/docs/src/figures/tree.ts", "export const tree = 1;\n");
  await put("packages/definitions/src/sources/edges.ts", "export const edges = 1;\n");
  await put("bun.lock", "{}\n");
  await put("packages/docs/package.json", manifest({ "@tackup/definitions": "workspace:*" }));
});

const manifest = (dependencies: Readonly<Record<string, string>>) =>
  `${JSON.stringify({ name: "@tackup/docs", dependencies: { yaml: "2.8.0", ...dependencies } })}\n`;

afterEach(async () => {
  await rm(checkout, { recursive: true, force: true });
});

describe("readerCodeDigest", () => {
  it.each([
    ["a reader source", "packages/docs/src/figures/tree.ts"],
    ["a definitions source the analysis imports", "packages/definitions/src/sources/edges.ts"],
    ["the lockfile, which pins Rspress and Rspack", "bun.lock"],
  ])("changes when %s changes", async (_, path) => {
    const before = readerCodeDigest(checkout);
    await put(path, "export const changed = 2;\n");

    expect(readerCodeDigest(checkout)).not.toBe(before);
  });

  it("follows the reader's workspace dependencies, and only those", async () => {
    await put("packages/core/src/script-api.ts", "export const api = 1;\n");
    const before = readerCodeDigest(checkout);
    await put("packages/core/src/script-api.ts", "export const api = 2;\n");
    const unrelated = readerCodeDigest(checkout);
    await put(
      "packages/docs/package.json",
      manifest({ "@tackup/definitions": "workspace:*", "@tackup/core": "workspace:*" }),
    );
    const depended = readerCodeDigest(checkout);
    await put("packages/core/src/script-api.ts", "export const api = 3;\n");

    expect(unrelated).toBe(before);
    expect(readerCodeDigest(checkout)).not.toBe(depended);
  });

  it("changes when a reader source is added or renamed", async () => {
    const before = readerCodeDigest(checkout);
    await put("packages/docs/src/corpus/facts.ts", "export const facts = 1;\n");
    const added = readerCodeDigest(checkout);
    await rename(
      join(checkout, "packages/docs/src/corpus/facts.ts"),
      join(checkout, "packages/docs/src/corpus/record.ts"),
    );

    expect(added).not.toBe(before);
    expect(readerCodeDigest(checkout)).not.toBe(added);
  });

  it("ignores tests and test helpers, which no reader runs", async () => {
    const before = readerCodeDigest(checkout);
    await put("packages/docs/src/source.test.ts", "it.todo('analyse');\n");
    await put("packages/docs/src/react.test-support.ts", "export const root = 1;\n");
    await put("packages/definitions/src/sources/edges.test.ts", "it.todo('edges');\n");

    expect(readerCodeDigest(checkout)).toBe(before);
  });

  it("ignores files outside the reader's code", async () => {
    const before = readerCodeDigest(checkout);
    await put("apps/cli/src/main.ts", "export {};\n");
    await put("packages/docs/README.md", "# Reader\n");

    expect(readerCodeDigest(checkout)).toBe(before);
  });
});

describe("readerCacheKey", () => {
  it("is the digest of this checkout's reader code in a source run", () => {
    const repository = fileURLToPath(new URL("../../../../", import.meta.url));

    expect(readerCacheKey()).toBe(readerCodeDigest(repository));
  });
});
