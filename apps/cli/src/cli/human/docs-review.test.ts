import { docsReviewWait, type ReviewBatch } from "@tackup/definitions";
import { describe, expect, it } from "vitest";
import { reviewBatch } from "#test/support/review-fixture.ts";
import { views } from "#test/support/views.ts";
import { outcomeBuildersOf } from "../envelope/outcomes.ts";
import { createPublicEnvelope } from "../envelope/public-outcome.ts";
import { expectViewContract } from "./human.test-support.ts";
import { renderDedicated } from "./render.ts";
import { makeStyle } from "./style.ts";

const path = "/Users/ada/plans/docs/plan.mdx";
const style = makeStyle({ color: false, homeDirectory: "/Users/ada", width: 100 });
const outcome = outcomeBuildersOf(docsReviewWait.payloads);
const received = (batch: ReviewBatch) =>
  createPublicEnvelope(
    "docs review wait",
    outcome.applied({ status: "received", project: "demo", batch }),
  );
const view = (envelope: ReturnType<typeof received>) =>
  renderDedicated(envelope, style, views) ?? "";

const block = { id: `${path}:3:3`, version: "v1" };
const full = reviewBatch({
  comments: [
    {
      id: "c1",
      target: "text",
      body: "Say how long\n\na batch is kept.",
      anchor: {
        status: "moved",
        block,
        source: { path, startLine: 5, endLine: 5 },
        quote: { exact: "nothing leaves\nthe machine", prefix: "", suffix: "" },
      },
    },
    {
      id: "c2",
      target: "figure",
      body: "Record who received it.",
      anchor: { status: "current", block, source: { path, startLine: 7, endLine: 9 } },
      figure: {
        id: "flow",
        title: "A batch reaches the agent",
        nodes: ["reader", "store"],
        state: { pinned: "store" },
        source: '<System\n\n  id="flow" />',
      },
    },
    { id: "c3", target: "block", body: "Gone?", anchor: { status: "stale", block } },
    {
      id: "c4",
      target: "figure",
      body: "Which?",
      anchor: { status: "stale", block },
      figure: { nodes: [], state: {} },
    },
  ],
  questions: [
    {
      number: "1",
      id: "agents",
      title: "Which agents?",
      context: "The first release teaches few.",
      multiple: true,
      options: [
        {
          letter: "a",
          value: "claude-code",
          label: "Claude Code",
          recommended: true,
          selected: true,
        },
        { letter: "b", value: "codex", label: "Codex", recommended: false, selected: true },
        { letter: "c", value: "cursor", label: "Cursor", recommended: false, selected: false },
      ],
      answered: true,
      comment: "Both\n\nat once.",
    },
    {
      number: "1.1",
      id: "name",
      title: "Its name?",
      multiple: false,
      options: [],
      answered: true,
      comment: "review wait",
    },
    {
      number: "2",
      id: "storage",
      title: "Where?",
      multiple: false,
      options: [
        { letter: "a", value: "state", label: "State", recommended: true, selected: false },
        { letter: "b", value: "page", label: "Page", recommended: false, selected: false },
      ],
      answered: false,
      comment: "",
    },
  ],
});

const { note: _, ...withoutNote } = reviewBatch({ comments: full.comments.slice(2, 3) });

describe("the docs review wait view", () => {
  it("lists comments by file and lines, then every question with its options, and the note", () => {
    expect(view(received(full)).trimEnd().split("\n")).toEqual([
      "tack docs review wait · demo · ✓ success",
      "",
      "  Review  20261202T002655000Z-aaaaaa",
      "  Page    ~/plans/docs/plan.mdx",
      "",
      "Comments (4)",
      "  1. text at ~/plans/docs/plan.mdx:5 (moved)",
      '     on "nothing leaves the machine"',
      "     > Say how long",
      "     > a batch is kept.",
      "  2. figure at ~/plans/docs/plan.mdx:7-9",
      '     figure flow "A batch reaches the agent"',
      "     nodes reader, store",
      '     state {"pinned":"store"}',
      "       <System",
      "",
      '         id="flow" />',
      "     > Record who received it.",
      "  3. block at a place the page no longer has",
      "     > Gone?",
      "  4. figure at a place the page no longer has",
      "     figure",
      "     > Which?",
      "",
      "Questions (2 of 3 answered)",
      "  #1 Which agents?",
      "     [x] a. Claude Code (recommended)",
      "     [x] b. Codex",
      "     [ ] c. Cursor",
      "     > Both",
      "     > at once.",
      "  #1.1 Its name?",
      "     > review wait",
      "  #2 Where? (not answered)",
      "     [ ] a. State (recommended)",
      "     [ ] b. Page",
      "",
      "Note",
      "  > Good direction.",
    ]);
    expectViewContract(received(full), { homeDirectory: "/Users/ada", views });
  });

  it("leaves a delivery it cannot read to the general view", () => {
    const envelope = createPublicEnvelope("docs review wait", {
      classification: "success",
      diagnostics: [],
      applied: { kind: "docs-review-delivery", status: "unknown" },
    });
    expect(renderDedicated(envelope, style, views)).toBeUndefined();
  });

  it("marks every line of the person's words, and keeps their indentation", () => {
    const long = "word ".repeat(30).trim();
    const text = view(
      received(reviewBatch({ note: `${long}\n  indented\n#2 Where? (not answered)` })),
    );
    const note = text.split("Note\n")[1]?.trimEnd().split("\n") ?? [];
    expect(note.length).toBe(4);
    expect(note.every((line) => line.startsWith("  > "))).toBe(true);
    expect(note).toContain("  >   indented");
  });

  it("says which answers changed or lost their question", () => {
    const text = view(
      received(
        reviewBatch({
          questions: [
            {
              number: "1",
              id: "keep",
              title: "Delete it?",
              multiple: false,
              options: [],
              answered: true,
              comment: "yes",
              changed: true,
            },
            {
              number: "2",
              id: "agents",
              title: "Which?",
              multiple: true,
              options: [],
              answered: false,
              comment: "",
              lostPicks: [{ value: "cursor", label: "Cursor" }, { value: "pi" }],
            },
          ],
          lostAnswers: [
            { id: "name", title: "Its name?", selected: ["a", "b"], comment: "review wait" },
          ],
        }),
      ),
    );
    expect(text).toContain("  #1 Delete it? (changed after it was answered)\n     > yes\n");
    expect(text).toContain(
      "  #2 Which?\n     [x] Cursor (no longer offered)\n     [x] pi (no longer offered)\n",
    );
    expect(text).toContain(
      "Answers to questions no longer on the page (1)\n  Its name? [a] [b]\n     > review wait\n",
    );
  });

  it("shows only the parts a review has", () => {
    const text = view(received(withoutNote));
    expect(text).not.toContain("Questions");
    expect(text).not.toContain("Note");
    expect(view(received(reviewBatch()))).not.toContain("Comments");
  });

  it("says a timed-out wait loses nothing, and gives the same wait again", () => {
    const timedOut = (page?: string, timeout?: number, cwd?: string) =>
      view(
        createPublicEnvelope(
          "docs review wait",
          outcome.applied({
            status: "timed-out",
            project: "demo",
            ...(page === undefined ? {} : { page }),
            ...(timeout === undefined ? {} : { timeout }),
            ...(cwd === undefined ? {} : { cwd }),
          }),
        ),
      );
    expect(timedOut()).toContain("a review sent meanwhile is kept");
    expect(timedOut().trimEnd().endsWith("tack docs review wait --project demo")).toBe(true);
    expect(timedOut("docs/plan.mdx", 540, "/Users/ada/app")).toContain(
      "tack docs review wait --project demo --cwd /Users/ada/app --page docs/plan.mdx --timeout 540",
    );
  });
});
