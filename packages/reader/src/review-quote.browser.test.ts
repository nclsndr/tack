// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { findQuote, quoteOf } from "./review-quote.ts";

let root: HTMLElement;
beforeEach(() => {
  root = document.createElement("div");
  document.body.replaceChildren(root);
});

const show = (html: string) => {
  root.innerHTML = html;
};
const text = (selector: string) => {
  const node = root.querySelector(selector)?.firstChild;
  if (node === null || node === undefined) throw new Error(`No text in ${selector}`);
  return node;
};
const range = (from: readonly [Node, number], to: readonly [Node, number]) => {
  const made = document.createRange();
  made.setStart(...from);
  made.setEnd(...to);
  return made;
};
const found = (quote: Parameters<typeof findQuote>[1]) => findQuote(root, quote)?.toString();

describe("quoteOf", () => {
  it("quotes words across inline marks, with context and without the reader's controls", () => {
    show(
      '<div data-reader-controls="true">12</div><p>Alpha <b>bold</b> omega.</p><aside data-review-ui="true">tray</aside><p>Next.</p>',
    );
    expect(quoteOf(range([text("p"), 2], [text("b"), 2]), root)).toEqual({
      exact: "pha bo",
      prefix: "Al",
      suffix: "ld omega.Next.",
    });
  });

  it("keeps 32 characters of context on each side", () => {
    show(`<p>${"a".repeat(50)}word${"b".repeat(50)}</p>`);
    expect(quoteOf(range([text("p"), 50], [text("p"), 54]), root)).toEqual({
      exact: "word",
      prefix: "a".repeat(32),
      suffix: "b".repeat(32),
    });
  });

  it("quotes a range whose ends are elements", () => {
    show("<p>One.</p><p>Two.</p><p>Three.</p>");
    expect(quoteOf(range([root, 1], [root, 2]), root)).toMatchObject({ exact: "Two." });
  });
});

describe("findQuote", () => {
  it.each([
    ["whole text nodes", "<p>Alpha <b>bold</b> omega.</p>", "bold", "Alpha ", " omega."],
    ["text across nodes", "<p>Alpha <b>bold</b> omega.</p>", "pha bold om", "Al", "ega."],
    [
      "the first copy",
      "<p>Ship it, said Ada.</p><p>Ship it, said Bo.</p>",
      "Ship it",
      "",
      ", said Ada.",
    ],
    [
      "the last copy",
      "<p>Ship it, said Ada.</p><p>Ship it, said Bo.</p>",
      "Ship it",
      "Ada.",
      ", said Bo.",
    ],
  ])("finds %s", (_, html, exact, prefix, suffix) => {
    show(html);
    const made = findQuote(root, { exact, prefix, suffix });
    expect(made?.toString()).toBe(exact);
    expect(made === null ? undefined : quoteOf(made, root)).toMatchObject({ exact });
  });

  it("tells copies apart by what surrounds them", () => {
    show("<p>Ship it, said Ada.</p><p>Ship it, said Bo.</p>");
    const at = (suffix: string) =>
      findQuote(root, { exact: "Ship it", prefix: "", suffix })?.startContainer.textContent;
    expect(at(", said Ada.")).toBe("Ship it, said Ada.");
    expect(at(", said Bo.")).toBe("Ship it, said Bo.");
  });

  it("finds the words again after an edit around them, and none once they are gone", () => {
    show("<p>New. Nothing leaves it at all.</p>");
    const quote = { exact: "leaves it", prefix: "Nothing ", suffix: "." };
    expect(found(quote)).toBe("leaves it");
    show("<p>Everything stays.</p>");
    expect(findQuote(root, quote)).toBeNull();
  });
});
