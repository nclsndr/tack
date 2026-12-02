import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { draftsRequest, sendDrafts } from "./review-draft-store.ts";
import { emptyDrafts, type ReviewDrafts } from "./review-drafts.ts";

const page = "/Users/ada/plans/docs/plan.mdx";
const drafts: ReviewDrafts = {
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

const load = async (of = page) => (await draftsRequest(directory, { page: of })).drafts;
/** Saves `next` on top of what is saved now, as the one tab of a page does. */
const save = async (next: ReviewDrafts, of = page) => {
  const { revision } = await draftsRequest(directory, { page: of });
  return draftsRequest(directory, { page: of, save: { revision, drafts: next } });
};

describe("review drafts", () => {
  it("answers no drafts for a page without any, and writes nothing", async () => {
    expect(await load()).toEqual(emptyDrafts);
    expect(await readdir(directory)).toEqual([]);
  });

  it("keeps the drafts of each page apart, in a private file", async () => {
    await save(drafts);
    await save({ ...drafts, note: "Other" }, "/Users/ada/other.mdx");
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
    await save(drafts);
    await save(emptyDrafts);
    expect(await readdir(join(directory, "drafts"))).toEqual([]);
    await save(drafts);
    const { revision } = await draftsRequest(directory, { page });
    expect(await sendDrafts(directory, page, revision, async () => "batch")).toEqual({
      sent: "batch",
    });
    expect(await load()).toEqual(emptyDrafts);
    expect(await readdir(join(directory, "drafts"))).toEqual([]);
  });

  it("sends drafts once, however many ask at the same time", async () => {
    const { revision } = await save(drafts);
    const sent: number[] = [];
    const outcomes = await Promise.all(
      [1, 2, 3].map((index) =>
        sendDrafts(directory, page, revision, async () => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          return sent.push(index);
        }),
      ),
    );
    expect(sent).toHaveLength(1);
    expect(outcomes.filter((outcome) => "sent" in outcome)).toHaveLength(1);
    expect(outcomes).toContainEqual({ drafts: emptyDrafts, revision: "", saved: false });
  });

  it("keeps the drafts of a review that was refused", async () => {
    const { revision } = await save(drafts);
    await expect(
      sendDrafts(directory, page, revision, () => Promise.reject(new Error("Refused"))),
    ).rejects.toThrow("Refused");
    expect(await load()).toEqual(drafts);
  });

  it("answers a sent review whose drafts cannot be removed", async () => {
    const { revision } = await save(drafts);
    const [name = ""] = await readdir(join(directory, "drafts"));
    const file = join(directory, "drafts", name);
    expect(
      await sendDrafts(directory, page, revision, async () => {
        await rm(file);
        await mkdir(file);
        return "batch";
      }),
    ).toEqual({ sent: "batch" });
  });

  it("refuses drafts made from others than the saved ones, and answers those", async () => {
    const { revision } = await save(drafts);
    const first = await draftsRequest(directory, {
      page,
      save: { revision, drafts: { ...drafts, note: "First" } },
    });
    expect(first).toMatchObject({ saved: true, drafts: { note: "First" } });
    expect(
      await draftsRequest(directory, {
        page,
        save: { revision, drafts: { ...drafts, note: "Second" } },
      }),
    ).toEqual({ saved: false, drafts: first.drafts, revision: first.revision });
    expect((await load()).note).toBe("First");
  });

  it("saves one of several drafts made from the same ones at once, whole", async () => {
    const answers = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        draftsRequest(directory, {
          page,
          save: { revision: "", drafts: { ...drafts, note: `Note ${index}` } },
        }),
      ),
    );
    expect(answers.filter(({ saved }) => saved === true)).toHaveLength(1);
    expect((await load()).note).toBe(answers.find(({ saved }) => saved === true)?.drafts.note);
    expect(await readdir(join(directory, "drafts"))).toHaveLength(1);
  });

  it("goes on after a failed action on the same page", async () => {
    await writeFile(join(directory, "drafts"), "a file");
    await expect(load()).rejects.toThrow();
    await rm(join(directory, "drafts"));
    expect(await load()).toEqual(emptyDrafts);
  });

  it("sends nothing when another tab saved since", async () => {
    const { revision } = await save(drafts);
    const later = await save({ ...drafts, note: "Later" });
    expect(await sendDrafts(directory, page, revision, async () => "batch")).toEqual({
      drafts: later.drafts,
      revision: later.revision,
      saved: false,
    });
    expect((await load()).note).toBe("Later");
  });

  it("refuses drafts that are not valid", async () => {
    await expect(
      draftsRequest(directory, { page, save: { revision: "", drafts: { note: 1 } } }),
    ).rejects.toThrow("The drafts are not valid");
  });

  it("refuses a saved file it cannot read, so it is never overwritten by empty drafts", async () => {
    await save(drafts);
    const [name = ""] = await readdir(join(directory, "drafts"));
    await writeFile(join(directory, "drafts", name), "{");
    await expect(load()).rejects.toThrow(join(directory, "drafts", name));
  });

  it("fails when the folder cannot be read", async () => {
    await writeFile(join(directory, "drafts"), "a file");
    await expect(load()).rejects.toThrow();
  });
});
