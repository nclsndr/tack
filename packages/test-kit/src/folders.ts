import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { onTestFinished } from "vitest";

/** File contents keyed by their path relative to a folder. */
export type FileTree = Readonly<Record<string, string>>;

/** Writes each file of `files` under `root`, creating its parent folders, and returns `root`. */
export const seedFiles = async (root: string, files: FileTree) => {
  await Promise.all(
    Object.entries(files).map(async ([relative, content]) => {
      const path = join(root, relative);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content);
    }),
  );
  return root;
};

/**
 * A new temporary folder, by its real path, holding `files`. `remove` deletes it: return it from
 * `beforeAll`, or pass it to `afterAll`, to remove the folder after the file's tests.
 */
export const scratchFolder = async (files: FileTree = {}) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tack-test-")));
  await seedFiles(root, files);
  return { root, remove: () => rm(root, { recursive: true, force: true }) };
};

/**
 * A {@link scratchFolder} that is removed when the current test finishes; returns its path. Call it
 * inside a test or a `beforeEach` hook: in `beforeAll` or at the top of a file, take a
 * `scratchFolder`.
 */
export const testFolder = async (files: FileTree = {}) => {
  const { root, remove } = await scratchFolder(files);
  onTestFinished(remove);
  return root;
};

/** Runs `run` in a {@link scratchFolder} and removes the folder afterwards, whatever `run` does. */
export const withScratchFolder = async (run: (root: string) => Promise<void>) => {
  const { root, remove } = await scratchFolder();
  try {
    await run(root);
  } finally {
    await remove();
  }
};
