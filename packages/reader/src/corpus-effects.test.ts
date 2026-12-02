import { chmod, mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, expect, it } from "vitest";
import { checkFiguresIn, loadProjectForSearch } from "./corpus-effects.ts";
import type { ReaderProjectInput } from "./types.ts";

const folders: string[] = [];
afterEach(async () => {
  await Promise.all(folders.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});
const folder = async () => {
  const path = await mkdtemp(join(tmpdir(), "tack-reader-corpus-"));
  folders.push(path);
  return path;
};

const input = (root: string, readerConfig?: string): ReaderProjectInput => ({
  project: { name: "docs", root },
  resources: [
    {
      sourceRegistrationId: "source",
      name: "docs",
      sourcePath: root,
      directoryPath: root,
      ...(readerConfig === undefined ? {} : { readerConfig: { kind: "file", path: readerConfig } }),
    },
  ],
  issues: [],
});

it("loads a project's saved docs for search", async () => {
  const root = await folder();
  await writeFile(join(root, "guide.md"), "# Guide\n\nOwnership.\n");
  const corpus = await Effect.runPromise(loadProjectForSearch(input(root)));
  expect(corpus.documents.map((document) => document.title)).toEqual(["Guide"]);
});

it("checks figures, and names a missing path apart from a failed read", async () => {
  const root = await folder();
  await writeFile(join(root, "page.md"), "# Page\n");
  expect(await Effect.runPromise(checkFiguresIn([root]))).toMatchObject({ figures: 0, failing: 0 });
  expect(
    await Effect.runPromise(Effect.flip(checkFiguresIn([join(root, "missing")]))),
  ).toMatchObject({ _tag: "FigureCheckError", kind: "path" });
  const locked = join(root, "locked");
  await mkdir(locked);
  await writeFile(join(locked, "page.md"), "# Locked\n");
  await chmod(locked, 0o000);
  try {
    expect(await Effect.runPromise(Effect.flip(checkFiguresIn([locked])))).toMatchObject({
      _tag: "FigureCheckError",
      kind: "read",
    });
  } finally {
    await chmod(locked, 0o700);
  }
});
