// @vitest-environment jsdom
import { act, createElement, createRef, Fragment, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Option, Question } from "./authoring/components.tsx";
import type { PageQuestion } from "./authoring/questions.ts";
import { testRoot, waitForReact } from "./react.test-support.ts";
import { emptyDrafts, type ReviewDrafts } from "./review-drafts.ts";
import { CommentBlockButton, ReviewProvider } from "./review.tsx";

const page = "/Users/ada/plans/plan.mdx";
const questions: readonly PageQuestion[] = [
  {
    id: "storage",
    number: "1",
    title: "Where?",
    multiple: false,
    options: [],
    version: "v1",
    line: 5,
  },
  {
    id: "name",
    number: "2",
    title: "Its name?",
    multiple: false,
    options: [],
    version: "v1",
    line: 9,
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

/** The engine's side of review, as the routes answer it. */
let engine: {
  drafts: ReviewDrafts;
  reviews: Array<Record<string, unknown>>;
  saves: number;
  fail: string | undefined;
  hold: Promise<void>;
};
let marked: ReadonlyArray<string>;

beforeEach(() => {
  engine = { drafts: emptyDrafts, reviews: [], saves: 0, fail: undefined, hold: Promise.resolve() };
  marked = [];
  window.getSelection()?.removeAllRanges();
  window.sessionStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const body = JSON.parse(typeof init.body === "string" ? init.body : "{}");
      await engine.hold;
      const answer = (value: object, status = 200) =>
        new Response(JSON.stringify(value), { status });
      if (engine.fail !== undefined) return answer({ error: engine.fail }, 409);
      if (url === "/__tack/review") {
        engine.reviews.push(body);
        engine.drafts = emptyDrafts;
        return answer({ batch: "20261202T002655Z-aaaaaa" });
      }
      if (body.drafts !== undefined) {
        engine.saves += 1;
        engine.drafts = body.drafts;
      }
      return answer({ drafts: engine.drafts });
    }),
  );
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
          children,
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
    expect(find('[role="dialog"]').getAttribute("aria-label")).toBe("Comment on Block");
    await key(field('[aria-label="Comment"]'), { key: "Enter" });
    await key(field('[aria-label="Comment"]'), { key: "Enter", ctrlKey: true });
    expect(ui.container.querySelector('[role="dialog"]')).not.toBeNull();
    await type(field('[aria-label="Comment"]'), "Split this.");
    await key(field('[aria-label="Comment"]'), { key: "Enter", metaKey: true });
    expect(document.activeElement).toBe(opener);
    await saved();
    expect(engine.drafts.comments).toMatchObject([
      { target: "block", body: "Split this.", block: { id: "prose", version: "prose-v1" } },
    ]);
  });

  it("closes without giving focus back to what cannot take it", async () => {
    await mountReady();
    const node = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    node.setAttribute("tabindex", "0");
    find('[data-source-id="figure"]').append(node);
    node.focus();
    expect(document.activeElement).toBe(node);
    await commentOn("figure");
    await click(button("Cancel"));
    expect(document.activeElement).toBe(document.body);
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
    expect(engine.drafts.comments.map(({ target, figure }) => ({ target, figure }))).toEqual([
      {
        target: "figure",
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
        answers: [{ question: "storage", selected: ["page"], comment: "" }],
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
      await Promise.resolve();
    });
    expect(marked).toEqual(["leaves the"]);
    await act(async () => {
      paragraph.textContent = "Gone.";
      await Promise.resolve();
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
});
