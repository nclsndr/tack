import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { expect, it } from "vitest";

const extensions = { ".ts": "ts", ".tsx": "tsx" } as const;

/** The modules `path` runs, itself included: type-only imports load nothing. */
const graphOf = async (path: string, seen: Map<string, readonly string[]>): Promise<void> => {
  if (seen.has(path) === true) return;
  const loader = path.endsWith(".tsx") === true ? extensions[".tsx"] : extensions[".ts"];
  const imports = new Bun.Transpiler({ loader })
    .scanImports(await readFile(path, "utf8"))
    .map((found) => found.path);
  seen.set(path, imports);
  await Promise.all(
    imports
      .filter((name) => name.startsWith(".") === true && /\.tsx?$/.test(name) === true)
      .map((name) => graphOf(join(dirname(path), name), seen)),
  );
};

it("loads no workspace package in the browser, since the published reader ships without them", async () => {
  const seen = new Map<string, readonly string[]>();
  await graphOf(join(import.meta.dirname, "runtime.tsx"), seen);
  expect([...seen.keys()].map((path) => path.split("/").at(-1))).toContain("review-drafts.ts");
  expect(
    [...seen].flatMap(([path, imports]) =>
      imports.filter((name) => name.startsWith("@tackup/")).map((name) => `${path} → ${name}`),
    ),
  ).toEqual([]);
});
