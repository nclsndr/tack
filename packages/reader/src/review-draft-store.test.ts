import { mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { draftsRequest, removeDrafts } from "./review-draft-store.ts";
import { emptyDrafts } from "./review-drafts.ts";

const page = "/Users/ada/plans/docs/plan.mdx";
const drafts = {
  comments: [
    {
      id: "c1",
      target: "text",
      body: "Say how long.",
      block: { id: `${page}:3:3`, version: "v1" },
      quote: { exact: "a batch", prefix: "", suffix: "" },
    },
  ],
  answers: [{ question: "storage", selected: ["state"], comment: "" }],
  note: "Half a note",
};

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "tack-drafts-"));
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

const load = (of = page) => draftsRequest(directory, { page: of });

describe("review drafts", () => {
  it("answers no drafts for a page without any, and writes nothing", async () => {
    expect(await load()).toEqual(emptyDrafts);
    expect(await readdir(directory)).toEqual([]);
  });

  it("keeps the drafts of each page apart, in a private file", async () => {
    await draftsRequest(directory, { page, drafts });
    await draftsRequest(directory, {
      page: "/Users/ada/other.mdx",
      drafts: { ...drafts, note: "Other" },
    });
    expect(await load()).toEqual(drafts);
    expect(await load("/Users/ada/other.mdx")).toMatchObject({ note: "Other" });
    const names = await readdir(join(directory, "drafts"));
    expect(names).toHaveLength(2);
    for (const name of names) {
      expect(name).toMatch(/^[0-9a-f]{32}\.json$/);
      expect((await stat(join(directory, "drafts", name))).mode & 0o777).toBe(0o600);
    }
    expect((await stat(join(directory, "drafts"))).mode & 0o777).toBe(0o700);
  });

  it("removes the file of drafts that became empty, and of a page that was sent", async () => {
    await draftsRequest(directory, { page, drafts });
    await draftsRequest(directory, { page, drafts: emptyDrafts });
    expect(await readdir(join(directory, "drafts"))).toEqual([]);
    await draftsRequest(directory, { page, drafts });
    await removeDrafts(directory, page);
    expect(await load()).toEqual(emptyDrafts);
  });

  it("saves the last of several drafts sent at once, whole", async () => {
    await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        draftsRequest(directory, { page, drafts: { ...drafts, note: `Note ${index}` } }),
      ),
    );
    expect((await load()).note).toMatch(/^Note \d$/);
    expect(await readdir(join(directory, "drafts"))).toHaveLength(1);
  });

  it("refuses drafts that are not valid", async () => {
    await expect(draftsRequest(directory, { page, drafts: { note: 1 } })).rejects.toThrow(
      "The drafts are not valid",
    );
  });

  it("refuses a saved file it cannot read, so it is never overwritten by empty drafts", async () => {
    await draftsRequest(directory, { page, drafts });
    const [name = ""] = await readdir(join(directory, "drafts"));
    await writeFile(join(directory, "drafts", name), "{");
    await expect(load()).rejects.toThrow(join(directory, "drafts", name));
  });

  it("fails when the folder cannot be read", async () => {
    await writeFile(join(directory, "drafts"), "a file");
    await expect(load()).rejects.toThrow();
  });
});
