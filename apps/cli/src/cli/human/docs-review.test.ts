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
      figure: { state: {} },
    },
  ],
  answers: [
    {
      question: "agents",
      title: "Which agents?",
      selected: [
        { value: "claude-code", label: "Claude Code" },
        { value: "codex", label: "Codex" },
      ],
      comment: "",
    },
    { question: "name", title: "Its name?", selected: [], comment: "review wait" },
  ],
  unanswered: [{ question: "storage", title: "Where?" }],
});

const { note: _, ...withoutNote } = reviewBatch({ comments: full.comments.slice(2, 3) });

describe("the docs review wait view", () => {
  it("lists comments by file and lines, then answers, unanswered questions and the note", () => {
    expect(view(received(full)).trimEnd().split("\n")).toEqual([
      "tack docs review wait · demo · ✓ success",
      "",
      "  Review  20261202T002655Z-aaaaaa",
      "  Page    ~/plans/docs/plan.mdx",
      "",
      "Comments (4)",
      "  1. text at ~/plans/docs/plan.mdx:5 (moved)",
      '     on "nothing leaves the machine"',
      "     > Say how long",
      "     > a batch is kept.",
      "  2. figure at ~/plans/docs/plan.mdx:7-9",
      '     figure flow "A batch reaches the agent"',
      '     state {"pinned":"store"}',
      "       <System",
      '       id="flow" />',
      "     > Record who received it.",
      "  3. block at place not found, the page changed",
      "     > Gone?",
      "  4. figure at place not found, the page changed",
      "     figure",
      "     > Which?",
      "",
      "Answers (2 of 3 questions)",
      "  agents: Claude Code, Codex",
      "  name: no option picked",
      "     > review wait",
      "  storage: not answered",
      "",
      "Note",
      "  > Good direction.",
    ]);
    expectViewContract(received(full), { homeDirectory: "/Users/ada", views });
  });

  it("shows only the parts a review has", () => {
    const text = view(received(withoutNote));
    expect(text).not.toContain("Answers");
    expect(text).not.toContain("Note");
    expect(view(received(reviewBatch()))).not.toContain("Comments");
  });

  it("says a timed-out wait loses nothing, and gives the same wait again", () => {
    const timedOut = (page?: string) =>
      view(
        createPublicEnvelope(
          "docs review wait",
          outcome.applied({
            status: "timed-out",
            project: "demo",
            ...(page === undefined ? {} : { page }),
          }),
        ),
      );
    expect(timedOut()).toContain("a review sent meanwhile is kept");
    expect(timedOut().trimEnd().endsWith("tack docs review wait --project demo")).toBe(true);
    expect(timedOut("docs/plan.mdx")).toContain(
      "tack docs review wait --project demo --page docs/plan.mdx",
    );
  });
});
