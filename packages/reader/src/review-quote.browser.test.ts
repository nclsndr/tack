// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import type { Quote } from "./review-drafts.ts";
import { documentText, findQuote, quoteOf } from "./review-quote.ts";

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
const find = (quote: Quote, blockId = "") => findQuote(root, documentText(root), quote, blockId);
const found = (quote: Quote) => find(quote)?.toString();
const block = (id: string, html: string) => `<div data-source-id="${id}">${html}</div>`;

describe("quoteOf", () => {
  it("quotes words across inline marks, with context and without the reader's controls", () => {
    show(
      '<div data-reader-controls="true">12</div><p>Alpha <b>bold</b> omega.</p><aside data-review-ui="true">tray</aside><p>Next.</p>',
    );
    expect(quoteOf(range([text("p"), 2], [text("b"), 2]), root)?.quote).toEqual({
      exact: "pha bo",
      prefix: "Al",
      suffix: "ld omega.Next.",
    });
  });

  it("keeps 32 characters of context on each side", () => {
    show(`<p>${"a".repeat(50)}word${"b".repeat(50)}</p>`);
    expect(quoteOf(range([text("p"), 50], [text("p"), 54]), root)?.quote).toEqual({
      exact: "word",
      prefix: "a".repeat(32),
      suffix: "b".repeat(32),
    });
  });

  it("quotes a range whose ends are elements", () => {
    show("<p>One.</p><p>Two.</p><p>Three.</p>");
    expect(quoteOf(range([root, 1], [root, 2]), root)?.quote).toMatchObject({ exact: "Two." });
  });

  it("leaves blank space around the words out, and names the element the first one is in", () => {
    show('<p id="a">Before.</p><p id="b">Ship it </p>');
    const picked = quoteOf(range([text("#a"), 7], [text("#b"), 8]), root);
    expect(picked?.quote).toEqual({ exact: "Ship it", prefix: "Before.", suffix: " " });
    expect(picked?.element).toBe(root.querySelector("#b"));
  });

  it("quotes nothing without document words", () => {
    show("<p>One. </p><textarea>Mine</textarea>");
    expect(quoteOf(range([text("p"), 4], [text("p"), 5]), root)).toBeUndefined();
    expect(quoteOf(range([text("textarea"), 0], [text("textarea"), 4]), root)).toBeUndefined();
  });

  it("leaves form fields, controls and drawing titles out of the context", () => {
    show(
      "<p>Word</p><textarea>Mine</textarea><button>Expand</button><svg><title>Flow</title></svg><style>p{}</style><p>Next</p>",
    );
    expect(quoteOf(range([text("p"), 0], [text("p"), 4]), root)?.quote.suffix).toBe("Next");
  });
});

describe("findQuote", () => {
  it.each([
    ["whole text nodes", "<p>Alpha <b>bold</b> omega.</p>", "bold", "Alpha ", " omega."],
    ["text across nodes", "<p>Alpha <b>bold</b> omega.</p>", "pha bold om", "Al", "ega."],
  ])("finds %s", (_, html, exact, prefix, suffix) => {
    show(html);
    expect(found({ exact, prefix, suffix })).toBe(exact);
  });

  it("tells copies apart by what surrounds them", () => {
    show("<p>Alpha 🎉 ready 🎉 done. Beta 🎉 ready 🎉 over.</p>");
    expect(find({ exact: "ready", prefix: "Beta 🎉 ", suffix: " 🎉 over." })?.startOffset).toBe(32);
  });

  it("tells equal copies apart by their block, also where the context starts before it", () => {
    show(block("a", "<p id='first'>Ship it.</p>") + block("b", "<p id='second'>Ship it.</p>"));
    const at = (id: string, quote: Quote) => find(quote, id)?.startContainer.parentElement?.id;
    const quote = { exact: "Ship it", prefix: "", suffix: "." };
    expect(at("a", quote)).toBe("first");
    expect(at("b", quote)).toBe("second");
    expect(at("b", { ...quote, prefix: "it." })).toBe("second");
  });

  it("finds nothing where the words are not shown", () => {
    show(block("a", "<p>Nothing leaves it.</p>"));
    expect(find({ exact: "leaves", prefix: "Nothing ", suffix: " at all" }, "a")).toBeNull();
  });

  it("reads a page of many text nodes in one pass", () => {
    show("<p>a<b>b</b></p>".repeat(5_000));
    const started = performance.now();
    expect(documentText(root).text).toHaveLength(10_000);
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
