import { basename } from "node:path";
import { describe, expect, it } from "vitest";
import { isReaderCache, isReaderCacheOf, readerCacheDirectory } from "./reader-cache.ts";

const project = { name: "demo", root: "/Users/ada/code/app" };

describe("readerCacheDirectory", () => {
  it.each([
    { other: project, same: true },
    { other: { ...project, root: "/Users/ada/code/app-review" }, same: false },
    { other: { ...project, name: "handbook" }, same: false },
  ])("gives one directory per project root: $other.name at $other.root", ({ other, same }) => {
    const directory = readerCacheDirectory("/Users/ada/.tack", project);
    expect(directory).toMatch(/^\/Users\/ada\/\.tack\/cache\/reader\/demo-[0-9a-f]{12}$/);
    expect(readerCacheDirectory("/Users/ada/.tack", other) === directory).toBe(same);
  });
});

describe("isReaderCacheOf", () => {
  const folderOf = (name: string, root: string) =>
    basename(readerCacheDirectory("/Users/ada/.tack", { name, root }));
  const owner = { name: "demo", roots: [project.root] };

  it.each([
    { cache: "its own root", folder: folderOf("demo", project.root), owned: true },
    { cache: "a root that left it", folder: folderOf("demo", "/Users/ada/gone"), owned: true },
    { cache: "its root, under its old name", folder: folderOf("old", project.root), owned: true },
    { cache: "another project", folder: folderOf("other", "/Users/ada/other"), owned: false },
    {
      cache: "a project whose name starts with its own",
      folder: folderOf("demo-0123456789ab", "/Users/ada/other"),
      owned: false,
    },
    { cache: "no project", folder: "demo", owned: false },
  ])("answers $owned for the cache of $cache", ({ folder, owned }) => {
    expect(isReaderCacheOf(folder, owner)).toBe(owned);
  });

  it("knows a cache from another entry of the folder", () => {
    expect(isReaderCache(folderOf("demo", project.root))).toBe(true);
    expect(isReaderCache(".DS_Store")).toBe(false);
  });
});
