// @vitest-environment jsdom
import { act, createElement, createRef, Fragment, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Option, PageQuestions, Question } from "./authoring/components.tsx";
import type { PageQuestion } from "./authoring/questions.ts";
import { FigureFrame } from "./figures/frame.tsx";
import { testRoot, waitForReact } from "./react.test-support.ts";
import { commentLimit, emptyDrafts, type ReviewDrafts } from "./review-drafts.ts";
import { reviewEngine, type ReviewEngine } from "./review-engine.test-support.ts";
import { CommentBlockButton, ReviewProvider } from "./review.tsx";

const page = "/Users/ada/plans/plan.mdx";
const questions: readonly PageQuestion[] = [
  {
    id: "storage",
    number: "1",
    title: "Where?",
    multiple: false,
    options: [
      { letter: "a", value: "state", label: "State", recommended: false },
      { letter: "b", value: "page", label: "Page", recommended: false },
    ],
    line: 5,
    version: "v1",
  },
  {
    id: "name",
    number: "2",
    title: "Its name?",
    multiple: false,
    options: [],
    line: 9,
    version: "v1",
  },
];
const textComment = (exact: string): ReviewDrafts["comments"][number] => ({
  id: `c-${exact.replaceAll(" ", "-")}`,
  target: "text",
  body: `About ${exact}`,
  block: { id: "prose", version: "prose-v1" },
  quote: { exact, prefix: "", suffix: "" },
});

const ui = testRoot();

let engine: ReviewEngine;
let marked: ReadonlyArray<string>;

beforeEach(() => {
  engine = reviewEngine();
  marked = [];
  window.getSelection()?.removeAllRanges();
  window.sessionStorage.clear();
  Range.prototype.getBoundingClientRect = () => new DOMRect(10, 20, 100, 20);
  return () => {
    Reflect.deleteProperty(Range.prototype, "getBoundingClientRect");
  };
});

/** A browser that marks text with the Custom Highlight API, which jsdom does not have. */
const withHighlights = () => {
  class FakeHighlight {
    readonly ranges: ReadonlyArray<Range>;
    constructor(...ranges: ReadonlyArray<Range>) {
      this.ranges = ranges;
    }
  }
  vi.stubGlobal("Highlight", FakeHighlight);
  vi.stubGlobal("CSS", {
    highlights: {
      set: (_: string, highlight: FakeHighlight) => {
        marked = highlight.ranges.map(String);
      },
      delete: () => {
        marked = [];
      },
    },
  });
};

const block = (id: string, children: ReactNode) =>
  createElement(
    "div",
    { "data-source-id": id, "data-source-version": `${id}-v1` },
    createElement("div", { "data-reader-controls": "true" }, createElement(CommentBlockButton)),
    children,
  );

const sheet = createRef<HTMLDivElement>();
const tray = createRef<HTMLDivElement>();
const layer = createRef<HTMLDivElement>();

const content = createElement(
  Fragment,
  null,
  block("prose", createElement("p", null, "Nothing leaves the machine.")),
  block(
    "figure",
    createElement(
      "figure",
      { id: "flow", "data-reader-state": '{"pin":"store"}' },
      createElement("figcaption", null, "A batch reaches the agent"),
      createElement("span", { "data-box": "reader" }),
      createElement("span", { "data-box": "store" }),
      createElement("span", { "data-box": "store" }),
    ),
  ),
  block("picture", createElement("figure", { "data-reader-state": "broken" }, "A picture")),
  createElement(CommentBlockButton),
  block(
    "ask",
    createElement(
      Question,
      { id: "storage", title: "Where?" },
      createElement(Option, { value: "state" }, "State"),
      createElement(Option, { value: "page" }, "Page"),
    ),
  ),
);

const mount = async (asked = questions, children: ReactNode = content) => {
  await ui.render(
    createElement(
      "div",
      { ref: layer },
      createElement("div", { ref: tray }),
      createElement(
        "div",
        { ref: sheet },
        createElement(
          ReviewProvider,
          { page, questions: asked, token: "session", sheet, tray, layer },
          createElement(PageQuestions, { value: asked }, children),
        ),
      ),
    ),
  );
};
const ready = () => waitForReact(() => expect(note().disabled).toBe(false));
const mountReady = async (...args: Parameters<typeof mount>) => {
  await mount(...args);
  await ready();
};

const find = (selector: string) => {
  const found = ui.container.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`Missing ${selector}`);
  return found;
};
const field = (selector: string) => {
  const found = ui.container.querySelector<HTMLTextAreaElement>(selector);
  if (found === null) throw new Error(`Missing ${selector}`);
  return found;
};
const note = () => field('[aria-label="Note on the whole page"]');
const button = (name: string) => {
  const found = Array.from(ui.container.querySelectorAll("button")).find(
    (candidate) => candidate.textContent.trim() === name,
  );
  if (found === undefined) throw new Error(`Missing button ${name}`);
  return found;
};
const click = (target: Element) =>
  act(async () => {
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
const type = (target: HTMLTextAreaElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
      target,
      value,
    );
    target.dispatchEvent(new Event("input", { bubbles: true }));
  });
const key = (target: Element, init: KeyboardEventInit) =>
  act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }));
  });
const select = (selector: string, from: number, to: number) =>
  act(async () => {
    const node = find(selector).firstChild;
    if (node === null) throw new Error(`No text in ${selector}`);
    window.getSelection()?.setBaseAndExtent(node, from, node, to);
    document.dispatchEvent(new Event("selectionchange"));
  });
const commentOn = async (selector: string) => {
  await click(find(`[data-source-id="${selector}"] .tack-comment-block`));
};
const add = async (words: string) => {
  await type(field('[aria-label="Comment"]'), words);
  await click(button("Add comment"));
};
const saved = () => waitForReact(() => expect(engine.saves).toBeGreaterThan(0));
const aFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
const status = () => find(".tack-review-status").textContent;

describe("commenting", () => {
  it("comments on selected text, with its quote and the block it is in", async () => {
    await mountReady();
    await select('[data-source-id="prose"] p', 8, 14);
    await act(async () => {
      find(".tack-review-float").dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
      );
    });
    expect(window.getSelection()?.toString()).toBe("leaves");
    await click(find(".tack-review-float"));
    expect(find('[role="dialog"]').getAttribute("aria-label")).toBe("Comment on “leaves”");
    expect(document.activeElement).toBe(field('[aria-label="Comment"]'));
    expect(button("Add comment").disabled).toBe(true);
    await add("  How long?  ");
    expect(ui.container.querySelector('[role="dialog"]')).toBeNull();
    expect(window.getSelection()?.toString()).toBe("");
    await saved();
    expect(engine.drafts.comments).toEqual([
      {
        id: expect.any(String),
        target: "text",
        body: "How long?",
        block: { id: "prose", version: "prose-v1" },
        quote: {
          exact: "leaves",
          prefix: "Nothing ",
          suffix: expect.stringMatching(/^ the machine\./),
        },
      },
    ]);
  });

  it("offers no comment without selected words inside the page", async () => {
    await mountReady();
    await select('[data-source-id="prose"] p', 3, 3);
    expect(ui.container.querySelector(".tack-review-float")).toBeNull();
    await select('[data-source-id="prose"] p', 7, 8);
    expect(ui.container.querySelector(".tack-review-float")).toBeNull();
    await select('[data-source-id="prose"] p', 0, 7);
    expect(ui.container.querySelector(".tack-review-float")).not.toBeNull();
    await act(async () => {
      window.getSelection()?.removeAllRanges();
      window.dispatchEvent(new Event("scroll"));
    });
    expect(ui.container.querySelector(".tack-review-float")).toBeNull();
  });

  it("comments on a block from its gutter, and gives focus back", async () => {
    await mountReady();
    const opener = find('[data-source-id="prose"] .tack-comment-block');
    opener.focus();
    await commentOn("prose");
    expect(find('[role="dialog"]').getAttribute("aria-label")).toBe(
      "Comment on Block “Nothing leaves the machine.”",
    );
    await key(field('[aria-label="Comment"]'), { key: "Enter" });
    await key(field('[aria-label="Comment"]'), { key: "Enter", ctrlKey: true });
    expect(ui.container.querySelector('[role="dialog"]')).not.toBeNull();
    await type(field('[aria-label="Comment"]'), "Split this.");
    await key(field('[aria-label="Comment"]'), { key: "Enter", metaKey: true });
    expect(document.activeElement).toBe(opener);
    await saved();
    expect(engine.drafts.comments).toMatchObject([
      {
        target: "block",
        body: "Split this.",
        block: { id: "prose", version: "prose-v1" },
        quote: { exact: "Nothing leaves the machine.", prefix: "", suffix: "" },
      },
    ]);
  });

  it("gives focus to the block's control when what had it cannot take it", async () => {
    await mountReady();
    const node = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    node.setAttribute("tabindex", "0");
    find('[data-source-id="figure"]').append(node);
    node.focus();
    expect(document.activeElement).toBe(node);
    await commentOn("figure");
    await click(button("Cancel"));
    expect(document.activeElement).toBe(find('[data-source-id="figure"] .tack-comment-block'));
  });

  it("closes the composer without a comment on Escape and on Cancel", async () => {
    await mountReady();
    await commentOn("prose");
    await key(field('[aria-label="Comment"]'), { key: "Escape" });
    expect(ui.container.querySelector('[role="dialog"]')).toBeNull();
    await commentOn("prose");
    await click(button("Cancel"));
    expect(ui.container.querySelector('[role="dialog"]')).toBeNull();
    expect(find(".tack-review-toggle").textContent).toContain("0 comments");
  });

  it("comments on a figure with its id, caption, nodes and state, or with what it has", async () => {
    await mountReady();
    await commentOn("figure");
    expect(find('[role="dialog"]').getAttribute("aria-label")).toBe(
      "Comment on Figure A batch reaches the agent",
    );
    await add("Record the receiver.");
    await commentOn("picture");
    await add("Redraw.");
    await waitForReact(() => expect(engine.drafts.comments).toHaveLength(2));
    expect(
      engine.drafts.comments.map(({ target, quote, figure }) => ({ target, quote, figure })),
    ).toEqual([
      {
        target: "figure",
        quote: { exact: "A batch reaches the agent", prefix: "", suffix: "" },
        figure: {
          id: "flow",
          title: "A batch reaches the agent",
          nodes: ["reader", "store"],
          state: { flow: { pin: "store" } },
        },
      },
      { target: "figure", figure: { nodes: [], state: {} } },
    ]);
  });

  it("comments on the block, not on a figure somewhere inside it", async () => {
    await mountReady(
      questions,
      block(
        "callout",
        createElement("aside", null, "See this.", createElement("figure", null, "F")),
      ),
    );
    await commentOn("callout");
    expect(find('[role="dialog"]').getAttribute("aria-label")).toBe(
      "Comment on Block “See this. F”",
    );
  });

  it("comments on each figure of a container from the figure, and on the container from its margin", async () => {
    const figure = (id: string, drawn: boolean) =>
      createElement(FigureFrame, {
        id,
        kind: "system",
        title: `Figure ${id}`,
        issues: [],
        readable: id,
        state: { step: 2 },
        ...(drawn === true
          ? { drawing: () => createElement("span", { "data-box": `${id}-node` }) }
          : { children: "Steps" }),
      });
    await mountReady(
      questions,
      createElement(
        Fragment,
        null,
        block(
          "callout",
          createElement("aside", null, "See ", figure("one", true), figure("two", false)),
        ),
        block("whole", figure("three", true)),
      ),
    );
    const controls = Array.from(ui.container.querySelectorAll(".tack-figure-comment"));
    expect(controls.map((control) => control.closest("figure")?.id)).toEqual(["one", "two"]);
    for (const [index, control] of controls.entries()) {
      await click(control);
      await add(`About ${index}`);
    }
    await commentOn("callout");
    await add("About all of it");
    await commentOn("whole");
    await add("About three");
    await waitForReact(() => expect(engine.drafts.comments).toHaveLength(4));
    const onCallout = { id: "callout", version: "callout-v1" };
    expect(engine.drafts.comments).toMatchObject([
      {
        target: "figure",
        block: onCallout,
        quote: { exact: "Figure one" },
        figure: {
          id: "one",
          title: "Figure one",
          nodes: ["one-node"],
          state: { one: { step: 2 } },
        },
      },
      { target: "figure", block: onCallout, figure: { id: "two", nodes: [] } },
      { target: "block", block: onCallout },
      { target: "figure", block: { id: "whole" }, figure: { id: "three" } },
    ]);
  });

  it("comments on a block without words", async () => {
    await mountReady(questions, block("rule", createElement("hr")));
    await commentOn("rule");
    await add("Remove it.");
    await saved();
    expect(engine.drafts.comments).toEqual([
      expect.objectContaining({ target: "block", body: "Remove it." }),
    ]);
    expect(engine.drafts.comments[0]).not.toHaveProperty("quote");
  });

  it("keeps the comment being written when another one is asked for", async () => {
    await mountReady();
    await commentOn("prose");
    await type(field('[aria-label="Comment"]'), "Half a thought");
    await commentOn("figure");
    expect(find('[role="dialog"]').getAttribute("aria-label")).toContain("Nothing leaves");
    expect(field('[aria-label="Comment"]').value).toBe("Half a thought");
    expect(find('[role="dialog"] [role="status"]').textContent).toBe(
      "Add or cancel the comment you are writing first.",
    );
    expect(document.activeElement).toBe(field('[aria-label="Comment"]'));
    await type(field('[aria-label="Comment"]'), " ");
    await commentOn("figure");
    expect(find('[role="dialog"]').getAttribute("aria-label")).toContain("Figure");
    expect(document.activeElement).toBe(field('[aria-label="Comment"]'));
    expect(ui.container.querySelector('[role="dialog"] [role="status"]')).toBeNull();
  });

  it("leaves Escape to an input method that is composing", async () => {
    await mountReady();
    await commentOn("prose");
    await key(field('[aria-label="Comment"]'), { key: "Escape", isComposing: true });
    expect(ui.container.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it("gives focus to the block's control after a comment on selected text", async () => {
    await mountReady();
    await select('[data-source-id="prose"] p', 0, 7);
    await click(find(".tack-review-float"));
    await add("Why?");
    expect(document.activeElement).toBe(find('[data-source-id="prose"] .tack-comment-block'));
  });

  it("places the words of a selection in the block they start in", async () => {
    await mountReady(
      questions,
      createElement(
        Fragment,
        null,
        block("first", createElement("p", null, "Before.")),
        block("second", createElement("p", null, "Ship it")),
      ),
    );
    const text = (id: string) => find(`[data-source-id="${id}"] p`).firstChild;
    await act(async () => {
      const [from, to] = [text("first"), text("second")];
      if (from === null || to === null) throw new Error("No text");
      window.getSelection()?.setBaseAndExtent(from, 7, to, 7);
      document.dispatchEvent(new Event("selectionchange"));
    });
    await click(find(".tack-review-float"));
    await add("Do.");
    await saved();
    expect(engine.drafts.comments).toMatchObject([
      {
        block: { id: "second" },
        quote: { exact: "Ship it", prefix: expect.stringMatching(/Before\.$/) },
      },
    ]);
  });

  it("offers no comment while the selection is out of view, and none on words that are not the page's", async () => {
    await mountReady(
      questions,
      createElement(
        Fragment,
        null,
        block("prose", createElement("p", null, "Nothing leaves the machine.")),
        block("pressed", createElement("button", { type: "button" }, "Press me")),
        createElement("p", { id: "loose" }, "Loose words"),
      ),
    );
    const rect = vi.spyOn(Range.prototype, "getBoundingClientRect");
    rect.mockReturnValue(new DOMRect(10, -100, 100, 20));
    await select('[data-source-id="prose"] p', 0, 7);
    expect(ui.container.querySelector(".tack-review-float")).toBeNull();
    rect.mockReturnValue(new DOMRect(10, window.innerHeight + 1, 100, 20));
    await select('[data-source-id="prose"] p', 0, 8);
    expect(ui.container.querySelector(".tack-review-float")).toBeNull();
    rect.mockReturnValue(new DOMRect(10, 20, 100, 20));
    for (const selector of ['[data-source-id="pressed"] > button', "#loose"]) {
      await select(selector, 0, 5);
      await click(find(".tack-review-float"));
      expect(ui.container.querySelector('[role="dialog"]')).toBeNull();
    }
    await select("#loose", 0, 5);
    await act(async () => {
      window.getSelection()?.removeAllRanges();
    });
    await click(find(".tack-review-float"));
    expect(ui.container.querySelector('[role="dialog"]')).toBeNull();
  });

  it("offers no comment on text outside the page", async () => {
    await mountReady();
    const outside = document.createElement("p");
    outside.textContent = "Elsewhere";
    document.body.append(outside);
    await act(async () => {
      window.getSelection()?.selectAllChildren(outside);
      document.dispatchEvent(new Event("selectionchange"));
    });
    expect(ui.container.querySelector(".tack-review-float")).toBeNull();
    outside.remove();
  });

  it("opens nothing for a control outside a block", async () => {
    await mountReady();
    const loose = Array.from(ui.container.querySelectorAll(".tack-comment-block")).find(
      (candidate) => candidate.closest("[data-source-id]") === null,
    );
    if (loose === undefined) throw new Error("Missing loose control");
    await click(loose);
    expect(ui.container.querySelector('[role="dialog"]')).toBeNull();
  });

  it("shows no comment control outside review mode", async () => {
    await ui.render(createElement(CommentBlockButton));
    expect(ui.container.innerHTML).toBe("");
  });
});

describe("the review tray", () => {
  it("counts the review, stays one line until opened, and removes a comment", async () => {
    engine.drafts = {
      comments: [
        textComment("leaves"),
        { ...textComment("gone"), quote: { exact: "x".repeat(80), prefix: "", suffix: "" } },
      ],
      answers: [{ question: "name", selected: [], comment: " " }],
      note: "",
    };
    await mountReady();
    const toggle = find(".tack-review-toggle");
    expect(toggle.textContent).toContain("2 comments · 0 of 2 answered");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(find(`[id="${toggle.getAttribute("aria-controls")}"]`).hidden).toBe(true);
    await click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const items = Array.from(ui.container.querySelectorAll(".tack-review-list li"));
    expect(items.map((item) => item.getAttribute("data-lost"))).toEqual(["false", "true"]);
    expect(items[1]?.textContent).toContain(`“${"x".repeat(60)}…” · no longer on the page`);
    await click(find('[aria-label="Remove comment on “leaves”"]'));
    expect(toggle.textContent).toContain("1 comment ·");
    await saved();
    expect(engine.drafts.comments.map(({ id }) => id)).toEqual(["c-gone"]);
  });

  it("sends a pick no longer offered with its label, says so, and forgets it on request", async () => {
    engine.drafts = {
      ...emptyDrafts,
      answers: [
        {
          question: "storage",
          selected: ["renamed"],
          labels: { renamed: "Old name" },
          comment: "",
        },
      ],
    };
    await mountReady();
    expect(find(".tack-review-toggle").textContent).toContain(
      "0 of 2 answered · 1 pick no longer offered",
    );
    expect(button("Send to the agent").disabled).toBe(false);
    expect(find(".tack-question-lost").textContent).toContain(
      "You picked what is no longer offered: Old name.",
    );
    await click(button("Forget it"));
    expect(ui.container.querySelector(".tack-question-lost")).toBeNull();
    expect(button("Send to the agent").disabled).toBe(true);
    await click(find('input[value="page"]'));
    expect(find(".tack-review-toggle").textContent).toContain("1 of 2 answered");
  });

  it("keeps a pick no longer offered beside another one, and the label of each", async () => {
    engine.drafts = {
      ...emptyDrafts,
      answers: [
        {
          question: "storage",
          selected: ["renamed", "unnamed", "state"],
          labels: { renamed: "Old name", state: "Was state" },
          comment: "",
        },
      ],
    };
    await mountReady(
      questions,
      createElement(
        Question,
        { id: "storage", title: "Where?", multiple: true },
        createElement(Option, { value: "state" }, "State"),
        createElement(Option, { value: "page" }, "Page"),
      ),
    );
    expect(find(".tack-question-lost").textContent).toContain("Old name, unnamed.");
    await click(find('input[value="page"]'));
    await saved();
    expect(engine.drafts.answers).toEqual([
      {
        question: "storage",
        title: "Where?",
        version: "v1",
        selected: ["renamed", "unnamed", "state", "page"],
        labels: { renamed: "Old name", state: "State", page: "Page" },
        comment: "",
      },
    ]);
  });

  it("holds no answer to a question the page does not declare", async () => {
    await mountReady(
      questions,
      createElement(Question, { id: "imported", title: "From a fragment?" }),
    );
    expect(find('[data-question="imported"]').hasAttribute("disabled")).toBe(true);
    expect(find(".tack-question-outside").textContent).toBe(
      "This question is not part of the review",
    );
    expect(find(".tack-review-toggle").textContent).toContain("0 of 2 answered");
    expect(button("Send to the agent").disabled).toBe(true);
  });

  it("keeps and sends the answers to questions the page no longer asks", async () => {
    engine.drafts = {
      ...emptyDrafts,
      answers: [
        { question: "gone", selected: ["a"], comment: "" },
        { question: "blank", selected: [], comment: " " },
      ],
    };
    await mountReady();
    expect(find(".tack-review-toggle").textContent).toContain(
      "0 of 2 answered · 1 answer to removed questions",
    );
    expect(button("Send to the agent").disabled).toBe(false);
  });

  it("holds only so many comments", async () => {
    engine.drafts = {
      ...emptyDrafts,
      comments: Array.from({ length: commentLimit }, (_, index) => ({
        ...textComment("leaves"),
        id: `c-${index}`,
      })),
    };
    await mountReady();
    await commentOn("prose");
    expect(ui.container.querySelector('[role="dialog"]')).toBeNull();
    expect(status()).toBe("A review holds 200 comments. Send it, then go on.");
    await type(note(), "And more");
    expect(status()).toBe("");
  });

  it("shows what another tab changed before it sends anything", async () => {
    await mountReady();
    await type(note(), "Mine");
    await saved();
    engine.elsewhere({ ...engine.drafts, comments: [textComment("leaves")] });
    await click(button("Send to the agent"));
    await waitForReact(() =>
      expect(status()).toBe("Another tab changed or sent this review. Check it, then send again."),
    );
    expect(engine.reviews).toEqual([]);
    expect(find(".tack-review-toggle").textContent).toContain("1 comment");
    expect(note().value).toBe("Mine");
    await click(button("Send to the agent"));
    await waitForReact(() => expect(status()).toContain("Sent."));
    expect(engine.reviews).toMatchObject([{ note: "Mine", comments: [{ body: "About leaves" }] }]);
  });

  it("no longer says it was sent once a comment is removed", async () => {
    await mountReady();
    await type(note(), "First");
    await click(button("Send to the agent"));
    await waitForReact(() => expect(status()).toContain("Sent."));
    await commentOn("prose");
    await add("More");
    expect(status()).toBe("");
  });

  it("copies its own words, not the page's selection", async () => {
    const copied = vi.fn();
    await ui.render(
      createElement(
        "div",
        { onCopy: copied },
        createElement("div", { ref: layer }),
        createElement("div", { ref: tray }),
        createElement(
          "div",
          { ref: sheet },
          createElement(
            ReviewProvider,
            { page, questions, token: "session", sheet, tray, layer },
            content,
          ),
        ),
      ),
    );
    await ready();
    await commentOn("prose");
    const copy = (target: Element) =>
      act(async () => {
        target.dispatchEvent(new Event("copy", { bubbles: true }));
      });
    await copy(note());
    await copy(field('[aria-label="Comment"]'));
    expect(copied).not.toHaveBeenCalled();
    await copy(find('[data-source-id="prose"] p'));
    expect(copied).toHaveBeenCalledOnce();
  });

  it("leaves the answers out of the count of a page that asks nothing", async () => {
    await mountReady([]);
    expect(find(".tack-review-toggle span").textContent).toBe("0 comments");
  });

  it("sends comments, answers and the note as one review, then starts empty", async () => {
    engine.drafts = { ...emptyDrafts, comments: [textComment("leaves")] };
    await mountReady();
    const radio = find('input[value="page"]');
    await click(radio);
    await type(note(), "Good direction.");
    expect(find(".tack-review-toggle").textContent).toContain("1 comment · 1 of 2 answered");
    await click(button("Send to the agent"));
    await waitForReact(() =>
      expect(status()).toBe("Sent. The agent receives it with tack docs review wait."),
    );
    expect(engine.reviews).toEqual([
      {
        page,
        url: window.location.href,
        comments: [textComment("leaves")],
        revision: "1",
        answers: [
          {
            question: "storage",
            title: "Where?",
            version: "v1",
            selected: ["page"],
            labels: { page: "Page" },
            comment: "",
          },
        ],
        note: "Good direction.",
      },
    ]);
    expect(note().value).toBe("");
    expect(button("Send to the agent").disabled).toBe(true);
    await type(note(), "Again");
    expect(status()).toBe("");
  });

  it("keeps everything when the review is refused, and takes no change while it is sent", async () => {
    engine.drafts = { ...emptyDrafts, note: "Keep me" };
    await mountReady();
    const held = Promise.withResolvers<void>();
    engine.hold = held.promise;
    engine.fail = "This page is no longer in the project's docs.";
    await click(button("Send to the agent"));
    expect(note().disabled).toBe(true);
    expect(find("fieldset").hasAttribute("disabled")).toBe(true);
    await commentOn("prose");
    expect(ui.container.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => held.resolve());
    await waitForReact(() =>
      expect(status()).toBe("This page is no longer in the project's docs."),
    );
    expect(note().value).toBe("Keep me");
    expect(note().disabled).toBe(false);
  });

  it("says when a refusal gives no reason", async () => {
    engine.drafts = { ...emptyDrafts, note: "Keep me" };
    await mountReady();
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 500 }));
    await click(button("Send to the agent"));
    await waitForReact(() => expect(status()).toBe("The reader refused the review."));
  });
});

describe("drafts", () => {
  it("shows an answer, and forgets it once it is empty again", async () => {
    engine.drafts = {
      ...emptyDrafts,
      answers: [{ question: "storage", selected: [], comment: "Local" }],
    };
    await mountReady();
    const answer = field('[aria-label="Comment on: Where?"]');
    expect(answer.value).toBe("Local");
    await type(answer, "");
    await saved();
    expect(engine.drafts.answers).toEqual([]);
  });

  it("saves several quick changes once, and the last one when the page closes", async () => {
    await mountReady();
    await type(note(), "a");
    await type(note(), "ab");
    await saved();
    expect(engine.saves).toBe(1);
    await type(note(), "abc");
    await ui.unmount();
    await vi.waitFor(() => expect(engine.drafts.note).toBe("abc"));
    expect(engine.saves).toBe(2);
  });

  it("saves when the window is left, and sends a large last save without keepalive", async () => {
    await mountReady();
    await type(note(), "é".repeat(40_000));
    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
    });
    await saved();
    const calls = vi.mocked(fetch).mock.calls.map(([, init]) => init?.keepalive);
    expect(calls).toEqual([true, false]);
  });

  it("takes no review when the drafts cannot be loaded, so it overwrites none", async () => {
    engine.fail = "The drafts of this page cannot be read.";
    await mount();
    await waitForReact(() => expect(status()).toBe("The drafts of this page cannot be read."));
    expect(note().disabled).toBe(true);
    expect(find("fieldset").hasAttribute("disabled")).toBe(true);
    await ui.unmount();
    expect(engine.saves).toBe(0);
  });

  it("says when a change is not saved, until one is", async () => {
    await mountReady();
    engine.fail = "Disk full";
    await type(note(), "a");
    await waitForReact(() => expect(status()).toBe("Not saved: Disk full"));
    engine.fail = undefined;
    await type(note(), "ab");
    await waitForReact(() => expect(status()).toBe(""));
    expect(engine.drafts.note).toBe("ab");
  });

  it("says a failure that is not an error", async () => {
    vi.stubGlobal("fetch", () => Promise.reject("offline"));
    await mount();
    await waitForReact(() => expect(status()).toBe("offline"));
  });

  it.each(["answers", "fails"])("ignores a load that %s after the page closed", async (how) => {
    const held = Promise.withResolvers<void>();
    engine.hold = held.promise;
    await mount();
    await ui.unmount();
    if (how === "fails") engine.fail = "Too late";
    held.resolve();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(ui.container.innerHTML).toBe("");
  });
});

describe("the open composer", () => {
  it("comes back with its words after the page reloads, and not once it is closed", async () => {
    await mountReady();
    await commentOn("figure");
    await type(field('[aria-label="Comment"]'), "Half a thought");
    await ui.unmount();
    await mountReady();
    expect(find('[role="dialog"]').getAttribute("aria-label")).toBe(
      "Comment on Figure A batch reaches the agent",
    );
    expect(field('[aria-label="Comment"]').value).toBe("Half a thought");
    expect(field('[aria-label="Comment"]').selectionStart).toBe("Half a thought".length);
    await click(button("Add comment"));
    await saved();
    expect(engine.drafts.comments).toMatchObject([
      { target: "figure", body: "Half a thought", figure: { nodes: ["reader", "store"] } },
    ]);
    await ui.unmount();
    await mountReady();
    expect(ui.container.querySelector('[role="dialog"]')).toBeNull();
  });

  it.each(["not json", '{"body":1}'])(
    "ignores a kept composer it cannot read: %s",
    async (kept) => {
      window.sessionStorage.setItem(`tack-review-composer:${page}`, kept);
      await mountReady();
      expect(ui.container.querySelector('[role="dialog"]')).toBeNull();
    },
  );

  it("still opens in a browser that keeps nothing", async () => {
    const refuse = () => {
      throw new Error("Storage is off");
    };
    vi.stubGlobal("sessionStorage", { getItem: refuse, setItem: refuse, removeItem: refuse });
    await mountReady();
    await commentOn("prose");
    await add("Kept in the drafts.");
    await saved();
    expect(engine.drafts.comments).toHaveLength(1);
  });
});

describe("highlights", () => {
  it("marks commented text, follows edits of the page, and clears on leaving", async () => {
    withHighlights();
    engine.drafts = { ...emptyDrafts, comments: [textComment("leaves the")] };
    await mountReady();
    expect(marked).toEqual(["leaves the"]);
    const paragraph = find('[data-source-id="prose"] p');
    await act(async () => {
      paragraph.textContent = "First. Nothing ever leaves the machine.";
      await aFrame();
    });
    expect(marked).toEqual(["leaves the"]);
    await act(async () => {
      paragraph.textContent = "Gone.";
      paragraph.textContent = "Gone!";
      await aFrame();
    });
    expect(marked).toEqual([]);
    expect(find(".tack-review-list").textContent).toContain("no longer on the page");
    await act(async () => {
      paragraph.textContent = "It leaves the page.";
      await Promise.resolve();
    });
    await ui.unmount();
    expect(marked).toEqual([]);
  });

  it("looks again only when the document changes", async () => {
    withHighlights();
    engine.drafts = { ...emptyDrafts, comments: [textComment("leaves the")] };
    await mountReady();
    marked = ["untouched"];
    await type(field('[aria-label="Comment on: Where?"]'), "leaves the");
    await act(aFrame);
    expect(marked).toEqual(["untouched"]);
  });

  it("marks nothing for comments on a block, and forgets the last mark", async () => {
    withHighlights();
    engine.drafts = { ...emptyDrafts, comments: [textComment("gone")] };
    await mountReady();
    expect(find(".tack-review-list").textContent).toContain("no longer on the page");
    await click(find('[aria-label="Remove comment on “gone”"]'));
    await commentOn("prose");
    await add("Split it.");
    expect(marked).toEqual([]);
    expect(find(".tack-review-list").textContent).not.toContain("no longer on the page");
  });

  it("shows the page and its review when the browser cannot mark", async () => {
    withHighlights();
    vi.stubGlobal("Highlight", function Broken() {
      throw new Error("No marks");
    });
    const warned = vi.spyOn(console, "warn").mockReturnValue(undefined);
    engine.drafts = { ...emptyDrafts, comments: [textComment("leaves the")] };
    await mountReady();
    expect(find(".tack-review-toggle").textContent).toContain("1 comment");
    expect(warned).toHaveBeenCalled();
  });
});
