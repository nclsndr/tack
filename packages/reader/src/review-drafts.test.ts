import { ReviewQuoteSchema } from "@tackup/definitions";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { mergeDrafts, QuoteSchema, emptyDrafts, type ReviewDrafts } from "./review-drafts.ts";

const comment = (id: string): ReviewDrafts["comments"][number] => ({
  id,
  target: "block",
  body: id,
  block: { id: "b", version: "v" },
});
const drafts = (parts: Partial<ReviewDrafts>): ReviewDrafts => ({ ...emptyDrafts, ...parts });
const answer = (question: string, selected: readonly string[], words = "") => ({
  question,
  selected,
  comment: words,
});

describe("QuoteSchema", () => {
  it("is the quote of a batch", () => {
    const shape = (schema: Schema.Top) => Schema.toJsonSchemaDocument(schema);
    expect(shape(QuoteSchema)).toEqual(shape(ReviewQuoteSchema));
  });
});

describe("mergeDrafts", () => {
  it.each([
    ["adds what each side added", ["a"], ["a", "m"], ["a", "t"], ["a", "t", "m"]],
    ["drops what this tab removed", ["a", "b"], ["b"], ["a", "b", "t"], ["b", "t"]],
    ["drops what the other tab sent", ["a"], ["a", "m"], [], ["m"]],
    ["keeps one of a comment both hold", [], ["m"], ["m"], ["m"]],
  ] as const)("%s", (_, base, mine, theirs, expected) => {
    const of = (ids: readonly string[]) => drafts({ comments: ids.map(comment) });
    expect(mergeDrafts(of(base), of(mine), of(theirs))).toEqual(of(expected));
  });

  it.each([
    ["unchanged here", "x", "x", "y", "y"],
    ["changed here", "x", "y", "x", "y"],
    ["sent elsewhere", "x", "x", "", ""],
    ["changed here and sent elsewhere", "x", "y", "", "y"],
    ["emptied here and changed elsewhere", "x", "", "z", "z"],
    ["changed alike", "x", "y", "y", "y"],
    ["changed on both sides", "x", "y", "z", "z\n\ny"],
  ])("merges a note %s", (_, base, mine, theirs, expected) => {
    expect(
      mergeDrafts(drafts({ note: base }), drafts({ note: mine }), drafts({ note: theirs })).note,
    ).toBe(expected);
  });

  it.each([
    [
      "theirs when this tab left it",
      [answer("q", ["a"])],
      [answer("q", ["a"])],
      [answer("q", ["b"])],
      [answer("q", ["b"])],
    ],
    ["none when it was sent", [answer("q", ["a"])], [answer("q", ["a"])], [], []],
    ["none when this tab emptied it", [answer("q", ["a"])], [], [answer("q", ["a"])], []],
    ["this tab's pick", [], [answer("q", ["a"])], [answer("q", ["b"])], [answer("q", ["a"])]],
    [
      "both words",
      [],
      [answer("q", ["a"], "mine")],
      [answer("q", ["b"], "theirs")],
      [answer("q", ["a"], "theirs\n\nmine")],
    ],
    [
      "this tab's change of what was sent",
      [answer("q", ["a"], "old")],
      [answer("q", ["b"], "new")],
      [],
      [answer("q", ["b"], "new")],
    ],
  ] as const)("keeps for an answer %s", (_, base, mine, theirs, expected) => {
    expect(
      mergeDrafts(drafts({ answers: base }), drafts({ answers: mine }), drafts({ answers: theirs }))
        .answers,
    ).toEqual(expected);
  });
});
