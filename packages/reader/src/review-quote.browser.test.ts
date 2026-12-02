// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import type { Quote } from "./review-drafts.ts";
import { documentText, excerpt, findQuote, isDocument, quoteOf } from "./review-quote.ts";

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
const gone = { id: "gone", version: "gone" };
const find = (quote: Quote, place = gone) => findQuote(root, documentText(root), quote, place);
const found = (quote: Quote, place = gone) => find(quote, place)?.toString();
const block = (id: string, version: string, html: string) =>
  `<div data-source-id="${id}" data-source-version="${version}">${html}</div>`;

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

describe("isDocument", () => {
  it.each([
    ["a paragraph", "p", true],
    ["its text", "p:text", true],
    ["the reader's controls", "[data-reader-controls]", false],
    ["a form field's text", "textarea:text", false],
  ])("tells %s apart", (_, selector, expected) => {
    show('<p>Words</p><div data-reader-controls="true">1</div><textarea>Mine</textarea>');
    const [name = "", part] = selector.split(":");
    const element = root.querySelector(name);
    if (element === null) throw new Error(`No ${name}`);
    expect(isDocument(part === "text" ? text(name) : element)).toBe(expected);
  });

  it("takes a node that left the page for none of it", () => {
    expect(isDocument(document.createTextNode("loose"))).toBe(false);
  });
});

describe("excerpt", () => {
  it("names an element by its words, shortened", () => {
    show(`<p>  Two
      words </p>`);
    expect(excerpt(root)).toBe("Two words");
    show("<li>One</li><li>and <b>two</b>.</li>");
    expect(excerpt(root)).toBe("One and two.");
    show(`<p>${"a".repeat(300)}</p>`);
    expect(excerpt(root)).toHaveLength(200);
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

  it.each([
    [", said Ada.", "Ship it, said Ada.", "Start. "],
    [", said Bo.", "Ship it, said Bo.", "said Ada."],
  ])("tells copies apart by what surrounds them: %s", (suffix, paragraph, prefix) => {
    show("<p>Start. </p><p>Ship it, said Ada.</p><p>Ship it, said Bo.</p>");
    expect(find({ exact: "Ship it", prefix, suffix })?.startContainer.textContent).toBe(paragraph);
  });

  it("tells copies apart past an emoji", () => {
    show("<p>Alpha 🎉 ready 🎉 done. Beta 🎉 ready 🎉 over.</p>");
    expect(find({ exact: "ready", prefix: "Beta 🎉 ", suffix: " 🎉 over." })?.startOffset).toBe(32);
  });

  it("finds the words again after an edit around them, and none once they are gone", () => {
    show("<p>New. Nothing leaves it at all.</p>");
    const quote = { exact: "leaves it", prefix: "Nothing ", suffix: "." };
    expect(found(quote)).toBe("leaves it");
    show("<p>Everything stays.</p>");
    expect(find(quote)).toBeNull();
  });

  it("looks in the block the reader saw first, then in one with the same content", () => {
    const quote = { exact: "ready", prefix: "", suffix: "" };
    const place = { id: "b", version: "v" };
    const at = () => find(quote, place)?.startContainer.parentElement?.id;
    const other = block("c", "v", '<p id="moved">ready</p>');
    const first = block("a", "x", '<p id="first">ready</p>');
    show(first + other + block("b", "v", '<p id="own">ready</p>'));
    expect(at()).toBe("own");
    show(first + other);
    expect(at()).toBe("moved");
  });

  it("takes words elsewhere only with their surroundings, or when they are long", () => {
    const quote = { exact: "ready", prefix: "they were ", suffix: " to go" };
    const place = { id: "b", version: "v" };
    show(block("a", "x", "<p>She is ready now.</p>"));
    expect(find(quote, place)).toBeNull();
    show(block("a", "x", "<p>Then they were ready to leave.</p>"));
    expect(found(quote, place)).toBe("ready");
    show(block("b", "x", "<p>She is ready now.</p>"));
    expect(found(quote, place)).toBe("ready");
    const long = { exact: "a sentence long enough to be itself", prefix: "x", suffix: "y" };
    show(block("a", "x", `<p>Now ${long.exact}, moved.</p>`));
    expect(found(long, place)).toBe(long.exact);
  });

  it("looks past a block of the same content that holds no document words", () => {
    show(block("b", "v", "<button>ready</button>") + "<p>they were ready to go</p>");
    const quote = { exact: "ready", prefix: "they were ", suffix: " to go" };
    expect(found(quote, { id: "b", version: "v" })).toBe("ready");
  });

  it("finds one character of a long page without running out of stack", () => {
    show(`<p>${"e".repeat(20_000)}</p>`);
    expect(found({ exact: "e", prefix: "", suffix: "" })).toBe("e");
  });

  it("reads a page of many text nodes in one pass", () => {
    show("<p>a<b>b</b></p>".repeat(5_000));
    const started = performance.now();
    expect(documentText(root).text).toHaveLength(10_000);
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
