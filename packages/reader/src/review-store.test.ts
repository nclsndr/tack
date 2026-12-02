import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReviewBatchSchema } from "@tackup/definitions";
import { Schema } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { saveReviewBatch } from "./review-store.ts";
import { analyzeDocument } from "./source.ts";
import type { ReaderDocument } from "./types.ts";

const path = "/Users/ada/plans/docs/plan.mdx";
const project = { name: "demo", root: "/Users/ada/app" };
const now = new Date("2026-12-02T00:26:55.123Z");

const original = [
  "# Plan",
  "",
  "The agent may start waiting before or after the person sends.",
  "",
  "Nothing leaves the machine.",
  "",
  '<Question id="storage" title="Where should batches live?">',
  '  <Option value="state" recommended>In the state directory</Option>',
  '  <Option value="page">Beside the page</Option>',
  "</Question>",
  "",
  '<Question id="name" title="What should it be called?" />',
].join("\n");

const page = (text: string): ReaderDocument => analyzeDocument(path, text, { requireTitle: false });

const corpusOf = (...documents: readonly ReaderDocument[]) => ({
  documents: [...documents],
  issues: [],
});

/** The block of `document` whose readable text contains `words`. */
const blockOf = (document: ReaderDocument, words: string) => {
  const found = document.blocks.find((block) => block.readable.includes(words));
  if (found === undefined) throw new Error(`No block holds "${words}".`);
  return { id: found.id, version: found.version };
};

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "tack-reviews-"));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

const request = (overrides: Record<string, unknown> = {}) => ({
  page: path,
  url: "http://127.0.0.1:4173/plan",
  comments: [],
  answers: [],
  note: "",
  ...overrides,
});

describe("saveReviewBatch", () => {
  it("repeats every question in page order, answered or not, with its context as authored", async () => {
    const asking = [
      "# Plan",
      "",
      '<Question id="storage" title="Where?">',
      "  Both are **private**.",
      "",
      '  <Option value="state">State</Option>',
      '  <Option value="page">Page</Option>',
      "</Question>",
      "",
      '<Question id="name" title="Its name?">',
      "  It shows in `--help`.",
      "</Question>",
    ].join("\n");
    const batch = await saveReviewBatch(
      directory,
      project,
      corpusOf(page(asking)),
      request({ answers: [{ question: "storage", selected: ["state"], comment: "" }] }),
      now,
    );
    expect(batch.questions).toEqual([
      {
        number: "1",
        id: "storage",
        title: "Where?",
        context: "Both are **private**.",
        multiple: false,
        options: [
          { letter: "a", value: "state", label: "State", recommended: false, selected: true },
          { letter: "b", value: "page", label: "Page", recommended: false, selected: false },
        ],
        answered: true,
        comment: "",
      },
      {
        number: "2",
        id: "name",
        title: "Its name?",
        context: "It shows in `--help`.",
        multiple: false,
        options: [],
        answered: false,
        comment: "",
      },
    ]);
    const file = JSON.parse(await readFile(join(directory, "pending", `${batch.id}.json`), "utf8"));
    expect(file.questions).toEqual(batch.questions);
  });

  it("writes one private batch file, with answers named by the page's own questions", async () => {
    const document = {
      ...page(original),
      resource: { sourceRegistrationId: "plans-1", name: "plans", sourcePath: "/Users/ada/plans" },
    };
    const batch = await saveReviewBatch(
      directory,
      project,
      corpusOf(document),
      request({
        answers: [
          { question: "storage", selected: ["state", "elsewhere"], comment: "  Keep it local. " },
          { question: "name", selected: [], comment: "   " },
          { question: "undeclared", selected: ["x"], comment: "dropped" },
        ],
        note: "  Good direction.  ",
      }),
      now,
    );

    expect(batch).toMatchObject({
      kind: "docs-review-batch",
      version: 1,
      id: expect.stringMatching(/^20261202T002655123Z-[0-9a-f]{6}$/),
      submittedAt: "2026-12-02T00:26:55.123Z",
      url: "http://127.0.0.1:4173/plan",
      project,
      page: {
        path,
        title: "Plan",
        route: "/plan",
        resource: { sourceRegistrationId: "plans-1", name: "plans" },
      },
      comments: [],
      questions: [
        {
          number: "1",
          id: "storage",
          title: "Where should batches live?",
          multiple: false,
          options: [
            { letter: "a", value: "state", recommended: true, selected: true },
            { letter: "b", value: "page", recommended: false, selected: false },
          ],
          answered: true,
          comment: "Keep it local.",
        },
        {
          number: "2",
          id: "name",
          title: "What should it be called?",
          options: [],
          answered: false,
          comment: "",
        },
      ],
      note: "Good direction.",
    });
    const file = join(directory, "pending", `${batch.id}.json`);
    expect(
      Schema.decodeUnknownSync(Schema.fromJsonString(ReviewBatchSchema))(
        await readFile(file, "utf8"),
      ),
    ).toEqual(batch);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect((await stat(join(directory, "pending"))).mode & 0o777).toBe(0o700);
    expect(await readdir(join(directory, "pending"))).toEqual([`${batch.id}.json`]);
  });

  it("leaves the note out when the reader wrote none", async () => {
    const batch = await saveReviewBatch(
      directory,
      project,
      corpusOf(page(original)),
      request({ answers: [{ question: "name", selected: [], comment: "review wait" }] }),
      now,
    );
    expect("note" in batch).toBe(false);
  });

  it.each([
    {
      status: "current",
      edited: original,
      words: "The agent may start",
      lines: [3, 3],
    },
    {
      status: "moved",
      edited: original.replace("# Plan\n", "# Plan\n\nA new paragraph above.\n"),
      words: "The agent may start",
      lines: [5, 5],
    },
    {
      status: "edited",
      edited: original.replace("after the person sends", "after a person sends"),
      words: "The agent may start",
      lines: [3, 3],
    },
    {
      status: "stale",
      edited: original.replace("The agent may start waiting before or", "Either side may start"),
      words: "The agent may start",
      lines: undefined,
    },
  ])(
    "anchors a comment as $status against the page as it is now",
    async ({ status, edited, lines }) => {
      const drafted = blockOf(page(original), "The agent may start");
      const batch = await saveReviewBatch(
        directory,
        project,
        corpusOf(page(edited)),
        request({
          comments: [
            {
              id: "c1",
              target: "text",
              body: "Say how long a batch is kept.",
              block: drafted,
              quote: { exact: "may start waiting", prefix: "The agent ", suffix: " before" },
            },
          ],
        }),
        now,
      );
      const [comment] = batch.comments;
      expect(comment?.anchor.status).toBe(status);
      expect(comment?.anchor.quote?.exact).toBe("may start waiting");
      expect(
        comment?.anchor.source === undefined
          ? undefined
          : [comment.anchor.source.startLine, comment.anchor.source.endLine],
      ).toEqual(lines);
      expect(comment?.anchor.block).toEqual(drafted);
      expect(comment?.anchor.found?.id).toBe(
        lines === undefined ? undefined : `${path}:${lines[0]}:${lines[1]}`,
      );
    },
  );

  it.each([
    ["first", ["Ship it on Monday, said the agent.", "Ship it on Monday, said the lead."], 3],
    ["last", ["Ship it on Monday, said the lead.", "Ship it on Monday, said the agent."], 5],
  ])(
    "finds an edited quote in the block whose context matches best, %s on the page",
    async (_, sentences, line) => {
      const text = ["# Plan", "", sentences[0], "", sentences[1]].join("\n");
      const drafted = blockOf(page(text), "said the agent");
      const batch = await saveReviewBatch(
        directory,
        project,
        corpusOf(page(text.replace("said the agent", "said the agent today"))),
        request({
          comments: [
            {
              id: "c1",
              target: "text",
              body: "Which Monday?",
              block: drafted,
              quote: { exact: "Ship it on Monday", prefix: "", suffix: ", said the agent." },
            },
          ],
        }),
        now,
      );
      expect(batch.comments[0]?.anchor).toMatchObject({
        status: "edited",
        source: { startLine: line, endLine: line },
      });
    },
  );

  it("keeps a stale comment without a quote on the block the reader saw, without source", async () => {
    const drafted = { id: `${path}:3:3`, version: "gone" };
    const batch = await saveReviewBatch(
      directory,
      project,
      corpusOf(page(original)),
      request({
        comments: [
          {
            id: "f1",
            target: "figure",
            body: "This figure is gone.",
            block: drafted,
            figure: { id: "flow", nodes: [], state: {} },
          },
        ],
      }),
      now,
    );
    expect(batch.comments[0]).toEqual({
      id: "f1",
      target: "figure",
      body: "This figure is gone.",
      anchor: { status: "stale", block: drafted },
      figure: { id: "flow", nodes: [], state: {} },
    });
  });

  it("gives a figure comment the figure's id, caption, state and authored source", async () => {
    const text = [
      "# Plan",
      "",
      '<System id="flow" title="A batch reaches the agent through a file" nodes={[]} />',
    ].join("\n");
    const document = page(text);
    const batch = await saveReviewBatch(
      directory,
      project,
      corpusOf(document),
      request({
        comments: [
          {
            id: "f1",
            target: "figure",
            body: "Record who received a batch.",
            block: blockOf(document, "A batch reaches the agent"),
            figure: {
              id: "flow",
              title: "A batch reaches the agent through a file",
              nodes: ["reader", "store"],
              state: { pinned: "store" },
            },
          },
        ],
      }),
      now,
    );
    expect(batch.comments).toEqual([
      {
        id: "f1",
        target: "figure",
        body: "Record who received a batch.",
        anchor: {
          status: "current",
          block: blockOf(document, "A batch reaches the agent"),
          found: {
            ...blockOf(document, "A batch reaches the agent"),
            kind: "mdxJsxFlowElement",
          },
          source: { path, startLine: 3, endLine: 3 },
        },
        figure: {
          id: "flow",
          title: "A batch reaches the agent through a file",
          nodes: ["reader", "store"],
          state: { pinned: "store" },
          source:
            '<System id="flow" title="A batch reaches the agent through a file" nodes={[]} />',
        },
      },
    ]);
  });

  it.each([
    {
      refusal: "a page that is not in the project",
      body: request({ page: "/Users/ada/plans/docs/gone.mdx" }),
      message: "This page is no longer in the project's docs. Reload the reader, then send again.",
    },
    {
      refusal: "a comment without words",
      body: request({
        comments: [{ id: "c1", target: "block", body: "   ", block: { id: "a", version: "b" } }],
      }),
      message: "a comment needs words",
    },
    {
      refusal: "a comment on text without its quote",
      body: request({
        comments: [{ id: "c1", target: "text", body: "Hm", block: { id: "a", version: "b" } }],
      }),
      message: "a comment on text needs its quote",
    },
    {
      refusal: "a comment on blank text",
      body: request({
        comments: [
          {
            id: "c1",
            target: "text",
            body: "Hm",
            block: { id: "a", version: "b" },
            quote: { exact: " ", prefix: "", suffix: "" },
          },
        ],
      }),
      message: "a comment on text needs its quote",
    },
    {
      refusal: "a comment on a figure without it",
      body: request({
        comments: [{ id: "c1", target: "figure", body: "Hm", block: { id: "a", version: "b" } }],
      }),
      message: "a comment on a figure needs its figure",
    },
    {
      refusal: "a review with nothing in it",
      body: request({ answers: [{ question: "name", selected: [], comment: "" }] }),
      message: "The review is empty: add a comment, an answer or a note, then send again.",
    },
  ])("refuses $refusal and writes nothing", async ({ body, message }) => {
    await expect(
      saveReviewBatch(directory, project, corpusOf(page(original)), body, now),
    ).rejects.toThrow(message);
    expect(await readdir(directory)).toEqual([]);
  });

  it("says why a page that cannot be read takes no review", async () => {
    const issue = {
      resource: { sourceRegistrationId: "plans-1", name: "plans" },
      sourcePath: "/Users/ada/plans",
      code: "document",
      message: "plan.mdx: cannot parse authored MDX",
      path,
    };
    await expect(
      saveReviewBatch(directory, project, { documents: [], issues: [issue] }, request(), now),
    ).rejects.toThrow("This page cannot be read right now: plan.mdx: cannot parse authored MDX");
  });

  it("says an answer is to another wording, and keeps answers to questions that are gone", async () => {
    const asking = (title: string) =>
      page(
        `# Plan\n\n<Question id="keep" title="${title}">\n<Option value="yes">Yes</Option>\n<Option value="no">No</Option>\n</Question>`,
      );
    const version = asking("Keep the data?").questions?.[0]?.version ?? "";
    const send = (document: ReaderDocument, answers: readonly unknown[]) =>
      saveReviewBatch(directory, project, corpusOf(document), request({ answers }), now);
    const same = await send(asking("Keep the data?"), [
      { question: "keep", title: "Keep the data?", version, selected: ["yes", "no"], comment: "" },
    ]);
    // One choice is one answer, whatever the browser sends.
    expect(same.questions[0]?.options.map((option) => option.selected)).toEqual([true, false]);
    expect("changed" in (same.questions[0] ?? {})).toBe(false);
    expect("lostAnswers" in same).toBe(false);
    const changed = await send(asking("Delete the data?"), [
      { question: "keep", title: "Keep the data?", version, selected: ["yes"], comment: "" },
      { question: "gone", title: "Its name?", version, selected: [], comment: " review wait " },
      { question: "older", selected: ["a"], comment: "" },
      { question: "untouched", selected: [], comment: " " },
    ]);
    expect(changed.questions[0]).toMatchObject({ title: "Delete the data?", changed: true });
    expect(changed.lostAnswers).toEqual([
      { id: "gone", title: "Its name?", selected: [], comment: "review wait" },
      { id: "older", title: "older", selected: ["a"], comment: "" },
    ]);
    const untouched = await send(asking("Delete the data?"), [
      { question: "keep", version, selected: [], comment: "" },
      { question: "gone", selected: [], comment: "Alone" },
    ]);
    expect("changed" in (untouched.questions[0] ?? {})).toBe(false);
    expect(untouched.lostAnswers).toHaveLength(1);
  });

  it("keeps every pick of a question that takes several", async () => {
    const document = page(
      '# Plan\n\n<Question id="agents" title="Which?" multiple>\n<Option value="a">A</Option>\n<Option value="b">B</Option>\n</Question>',
    );
    const batch = await saveReviewBatch(
      directory,
      project,
      corpusOf(document),
      request({ answers: [{ question: "agents", selected: ["b", "a", "gone"], comment: "" }] }),
      now,
    );
    expect(batch.questions[0]?.options.map((option) => option.selected)).toEqual([true, true]);
    expect(batch.questions[0]?.lostPicks).toEqual([{ value: "gone" }]);
  });

  it("sends a pick the question no longer offers, with its label, also when it is all there is", async () => {
    const document = page(
      '# Plan\n\n<Question id="agents" title="Which?" multiple>\n<Option value="a">A</Option>\n<Option value="pi">Pi</Option>\n</Question>',
    );
    const batch = await saveReviewBatch(
      directory,
      project,
      corpusOf(document),
      request({
        answers: [
          {
            question: "agents",
            selected: ["cursor"],
            labels: { cursor: "Cursor" },
            comment: "",
          },
        ],
      }),
      now,
    );
    expect(batch.questions).toMatchObject([
      { answered: false, lostPicks: [{ value: "cursor", label: "Cursor" }] },
    ]);
  });

  it("saves a review even when an old received one cannot be removed", async () => {
    await mkdir(join(directory, "received"), { recursive: true });
    await symlink(
      "/Users/ada/nowhere",
      join(directory, "received", "20261001T000000000Z-aaaaaa.json"),
    );
    const batch = await saveReviewBatch(
      directory,
      project,
      corpusOf(page(original)),
      request({ note: "Hi" }),
      now,
    );
    expect(await readdir(join(directory, "pending"))).toEqual([`${batch.id}.json`]);
  });

  it("sorts reviews by when they were sent, within a second too", async () => {
    const ids = await Promise.all(
      [1, 2, 3].map(
        async (milliseconds) =>
          (
            await saveReviewBatch(
              directory,
              project,
              corpusOf(page(original)),
              request({ note: "Hi" }),
              new Date(now.getTime() + milliseconds),
            )
          ).id,
      ),
    );
    expect(ids.toSorted()).toEqual(ids);
  });

  it("removes batches an agent received over 30 days ago, however old, and keeps pending ones", async () => {
    await mkdir(join(directory, "received"), { recursive: true });
    await mkdir(join(directory, "pending"), { recursive: true });
    const long = "20261001T000000Z-aaaaaa.json";
    const lately = "20261001T000000Z-bbbbbb.json";
    const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
    for (const [name, received] of [
      [long, daysAgo(31)],
      [lately, daysAgo(29)],
    ] as const) {
      await writeFile(join(directory, "received", name), "{}");
      await utimes(join(directory, "received", name), received, received);
    }
    await writeFile(join(directory, "pending", long), "{}");
    await utimes(join(directory, "pending", long), daysAgo(31), daysAgo(31));
    await saveReviewBatch(
      directory,
      project,
      corpusOf(page(original)),
      request({ note: "Hi" }),
      now,
    );
    expect(await readdir(join(directory, "received"))).toEqual([lately]);
    expect(await readdir(join(directory, "pending"))).toContain(long);
  });
});
