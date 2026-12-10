// @vitest-environment jsdom
import { act, createElement } from "react";
import { describe, expect, it } from "vitest";
import { interactionContext } from "../browser.ts";
import { pressKey, settle } from "../popover.test-support.ts";
import { House } from "lucide-react";
import { DocsIconSet } from "../icons/docs-icon.tsx";
import { Callout, Option, PageQuestions, Question, Tab, Tabs, Term } from "./components.tsx";
import { documentQuestions } from "./questions.ts";
import { testRoot } from "../react.test-support.ts";

const ui = testRoot();

async function render(element: ReturnType<typeof createElement>): Promise<void> {
  await ui.render(element);
  await settle();
}

describe("Callout", () => {
  it("marks its kind with an icon and a title, and copies as kind, title and text", async () => {
    await render(
      createElement(
        Callout,
        { kind: "warning", title: "Breaking" },
        createElement("p", null, "No aliases."),
      ),
    );
    const aside = ui.container.querySelector("aside");
    expect(aside?.getAttribute("data-kind")).toBe("warning");
    expect(aside?.getAttribute("aria-label")).toBe("Warning: Breaking");
    expect(aside?.querySelector("svg.lucide-triangle-alert")?.getAttribute("aria-hidden")).toBe(
      "true",
    );
    expect(interactionContext(ui.container).readable).toBe("Warning: Breaking\nNo aliases.");
  });

  it("defaults to a note and names it by its kind without a title", async () => {
    await render(createElement(Callout, null, "Plain."));
    expect(ui.container.querySelector("aside")?.getAttribute("aria-label")).toBe("Note");
    expect(ui.container.querySelector("svg.lucide-info")).not.toBeNull();
    expect(interactionContext(ui.container).readable).toBe("Note\nPlain.");
  });

  it("draws a named docs icon from the icon set in place of its kind's own", async () => {
    await render(
      createElement(
        DocsIconSet.Provider,
        { value: { house: House } },
        createElement(Callout, { kind: "tip", icon: "house" }),
      ),
    );
    expect(ui.container.querySelector("aside svg.lucide-house")).not.toBeNull();
    expect(ui.container.querySelector("aside svg.lucide-lightbulb")).toBeNull();
    expect(interactionContext(ui.container).readable).toBe("Tip");
  });
});

describe("Tabs", () => {
  const tabs = () =>
    createElement(
      Tabs,
      null,
      createElement(Tab, { label: "npm" }, "npm install --global @tackup/cli"),
      createElement(Tab, { label: "Bun" }, "bun add --global @tackup/cli"),
    );
  const tab = (name: string) =>
    Array.from(ui.container.querySelectorAll<HTMLElement>('[role="tab"]')).find(
      (candidate) => candidate.textContent === name,
    );

  it("shows the first tab, switches on a tab and with the arrow keys", async () => {
    await render(tabs());
    expect(tab("npm")?.getAttribute("aria-selected")).toBe("true");
    expect(ui.container.querySelector('[role="tabpanel"]:not([hidden])')?.textContent).toBe(
      "npm install --global @tackup/cli",
    );
    await act(async () => tab("Bun")?.click());
    await settle();
    expect(ui.container.querySelector('[role="tabpanel"]:not([hidden])')?.textContent).toBe(
      "bun add --global @tackup/cli",
    );
    tab("Bun")?.focus();
    await pressKey(tab("Bun") ?? null, "ArrowLeft");
    expect(document.activeElement).toBe(tab("npm"));
  });

  it("finds Tabs that MDX wrapped in a paragraph", async () => {
    await render(
      createElement(
        Tabs,
        null,
        createElement(
          "p",
          null,
          createElement(Tab, { label: "One" }, "first"),
          createElement(Tab, { label: "Two" }, "second"),
        ),
      ),
    );
    expect(
      Array.from(ui.container.querySelectorAll('[role="tab"]'), (item) => item.textContent),
    ).toEqual(["One", "Two"]);
  });

  it("shows a Tab outside Tabs as its content alone, and ignores text between tabs", async () => {
    await render(createElement(Tab, { label: "Alone" }, "only content"));
    expect(ui.container.innerHTML).toBe("<div>only content</div>");
    await render(
      createElement(Tabs, null, "stray text", createElement(Tab, { label: "One" }, "first")),
    );
    expect(
      Array.from(ui.container.querySelectorAll('[role="tab"]'), (item) => item.textContent),
    ).toEqual(["One"]);
  });

  it("copies every tab, each under its label, whichever is shown", async () => {
    await render(tabs());
    expect(interactionContext(ui.container).readable).toBe(
      "npm\nnpm install --global @tackup/cli\n\nBun\nbun add --global @tackup/cli",
    );
  });
});

describe("Term", () => {
  it("defines a word on hover or focus, and keeps the definition in the text for screen readers", async () => {
    await render(createElement(Term, { title: "A folder of resources Tack reads" }, "source"));
    const dfn = ui.container.querySelector("dfn");
    expect(dfn?.getAttribute("tabindex")).toBe("0");
    expect(dfn?.textContent).toBe("source (A folder of resources Tack reads)");
    expect(dfn?.querySelector(".sr-only")?.textContent).toBe(" (A folder of resources Tack reads)");
  });
});

describe("Question", () => {
  const storage = () =>
    createElement(
      Question,
      { id: "storage", title: "Where do batches live?" },
      createElement(Option, { value: "state", recommended: true }, "In the state directory"),
      createElement(Option, { value: "page" }, "Beside the page"),
    );
  const inputs = () => Array.from(ui.container.querySelectorAll<HTMLInputElement>("input"));
  /** `question` on a page that declares it, so it takes an answer. */
  const onItsPage = (id: string, title: string, question: ReturnType<typeof createElement>) =>
    createElement(
      PageQuestions,
      {
        value: [{ id, title, number: "1", multiple: false, options: [], line: 1, version: "v" }],
      },
      question,
    );

  it("asks a single choice with radios, under a title inside the box, and takes a comment", async () => {
    await render(onItsPage("storage", "Where do\n batches live?", storage()));
    const box = ui.container.querySelector("fieldset");
    const title = box?.querySelector('[role="heading"]');
    expect(box?.querySelector("legend")).toBeNull();
    expect(title?.textContent).toBe("#1Where do batches live?");
    // The box and its choices are named by the title a reader sees.
    expect(box?.getAttribute("aria-labelledby")).toBe(title?.id);
    expect(ui.container.querySelector('[role="radiogroup"]')?.getAttribute("aria-labelledby")).toBe(
      title?.id,
    );
    expect(inputs().map((input) => [input.type, input.name, input.value])).toEqual([
      ["radio", "question-storage", "state"],
      ["radio", "question-storage", "page"],
    ]);
    await act(async () => inputs()[1]?.click());
    expect(inputs().map((input) => input.checked)).toEqual([false, true]);
    await act(async () => inputs()[0]?.click());
    expect(inputs().map((input) => input.checked)).toEqual([true, false]);
    expect(ui.container.querySelector("textarea")?.getAttribute("aria-label")).toBe(
      "Comment on: Where do batches live?",
    );
  });

  it("marks the recommended option right after its label, and no other", async () => {
    await render(storage());
    const marks = Array.from(ui.container.querySelectorAll(".tack-question-recommended"));
    expect(marks.map((mark) => mark.textContent)).toEqual(["Recommended"]);
    expect(marks[0]?.previousElementSibling?.textContent).toBe("In the state directory");
  });

  it("shows its context between the title and the options, wherever the author put it", async () => {
    await render(
      createElement(
        Question,
        { id: "storage", title: "Where?" },
        createElement(Option, { value: "state" }, "State"),
        createElement("p", null, "Both are private."),
        createElement("p", null, createElement(Option, { value: "page" }, "Page")),
        createElement("ul", null, createElement("li", null, "One can move.")),
      ),
    );
    const parts = Array.from(ui.container.querySelector("fieldset")?.children ?? []);
    expect(parts.map((part) => part.className)).toEqual([
      "tack-question-title",
      "tack-question-outside",
      "tack-question-context",
      "tack-question-options",
      "",
    ]);
    expect(parts[2]?.textContent).toBe("Both are private.One can move.");
    expect(inputs().map((input) => input.value)).toEqual(["state", "page"]);
    expect(interactionContext(ui.container).readable).toBe(
      "Question: Where?\n\nBoth are private.\n\n- One can move.\n\n- State\n- Page",
    );
  });

  it("shows and copies context that is bare text", async () => {
    await render(createElement(Question, { id: "why", title: "Why?" }, "Two words."));
    expect(ui.container.querySelector(".tack-question-context")?.textContent).toBe("Two words.");
    expect(interactionContext(ui.container).readable).toBe("Question: Why?\n\nTwo words.");
  });

  it("keeps the context around options it stands with, which the check refuses", async () => {
    await render(
      createElement(
        Question,
        { id: "q", title: "T?" },
        createElement(
          "p",
          null,
          "Why ",
          createElement("b", null, "now"),
          ".",
          createElement(Option, { value: "a" }, "A"),
          createElement(Option, { value: "b" }, "B"),
        ),
      ),
    );
    expect(ui.container.querySelector(".tack-question-context")?.textContent).toBe("Why now.");
    expect(inputs().map((input) => input.value)).toEqual(["a", "b"]);
  });

  it("copies context as it reads: inline marks, lists, tables, code and components once", async () => {
    await render(
      createElement(
        Question,
        { id: "q", title: "T?" },
        "Why ",
        createElement("b", null, "it"),
        " matters.",
        createElement(
          "ul",
          null,
          createElement("li", null, createElement("p", null, "one")),
          createElement("li", null, "two"),
        ),
        createElement(
          "table",
          null,
          createElement(
            "thead",
            null,
            createElement(
              "tr",
              null,
              createElement("th", null, "h1"),
              createElement("th", null, "h2"),
            ),
          ),
          createElement(
            "tbody",
            null,
            createElement(
              "tr",
              null,
              createElement("td", null, "c1"),
              createElement("td", null, "c2"),
            ),
          ),
        ),
        createElement("pre", null, "run\n  it"),
        createElement("p", null, "a", createElement("br"), "b", createElement("svg", null, "icon")),
        createElement(Callout, { title: "Cost" }, "Both are private."),
      ),
    );
    expect(interactionContext(ui.container).readable).toBe(
      [
        "Question: T?",
        "Why it matters.",
        "- one\n- two",
        "h1 | h2\nc1 | c2",
        "run\n  it",
        "a\nb",
        "Note: Cost\nBoth are private.",
      ].join("\n\n"),
    );
  });

  it("copies its own options, not those of a question its context brings in", async () => {
    const Part = () =>
      createElement(
        Question,
        { id: "part", title: "Part?" },
        createElement(Option, { value: "x" }, "X"),
        createElement(Option, { value: "y" }, "Y"),
      );
    await render(
      createElement(
        Question,
        { id: "q", title: "T?" },
        createElement(Part),
        createElement(Option, { value: "a" }, "A"),
        createElement(Option, { value: "b" }, "B"),
      ),
    );
    expect(interactionContext(ui.container).readable).toBe(
      "Question: T?\n\n- A\n- B\n\nQuestion: Part?\n\n- X\n- Y",
    );
  });

  it("shows no context box for a question without one", async () => {
    await render(storage());
    expect(ui.container.querySelector(".tack-question-context")).toBeNull();
  });

  it("asks a multiple choice with checkboxes that pick and unpick", async () => {
    await render(
      onItsPage(
        "agents",
        "Which agents?",
        createElement(
          Question,
          { id: "agents", title: "Which agents?", multiple: true },
          createElement(
            "p",
            null,
            createElement(Option, { value: "claude" }, "Claude Code"),
            " or ",
            createElement(Option, { value: "codex" }, "Codex"),
          ),
        ),
      ),
    );
    expect(ui.container.querySelector('[role="group"]')).not.toBeNull();
    expect(inputs().map((input) => input.type)).toEqual(["checkbox", "checkbox"]);
    await act(async () => inputs()[0]?.click());
    await act(async () => inputs()[1]?.click());
    expect(inputs().map((input) => input.checked)).toEqual([true, true]);
    await act(async () => inputs()[0]?.click());
    expect(inputs().map((input) => input.checked)).toEqual([false, true]);
  });

  it("asks a free answer with only a text field", async () => {
    await render(
      onItsPage(
        "name",
        "What should it be called?",
        createElement(Question, { id: "name", title: "What should it be called?" }),
      ),
    );
    expect(inputs()).toEqual([]);
    const field = ui.container.querySelector("textarea");
    expect(field?.getAttribute("placeholder")).toBe("Your answer");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
        field,
        "tack docs review wait",
      );
      field?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(field?.value).toBe("tack docs review wait");
  });

  it.each([
    ["another id", "elsewhere", "Where do batches live?"],
    ["its id with another title", "storage", "Where do drafts live?"],
  ])("takes no answer on a page that declares %s, and says so", async (_, id, title) => {
    await render(createElement("div", null, onItsPage(id, title, storage())));
    const box = ui.container.querySelector("fieldset");
    expect(box?.hasAttribute("disabled")).toBe(true);
    expect(box?.querySelector(".tack-question-outside")?.textContent).toBe(
      "This question is not part of the review",
    );
    expect(box?.querySelector(".tack-question-number")).toBeNull();
    await act(async () => inputs()[0]?.click());
    expect(inputs().map((input) => input.checked)).toEqual([false, false]);
  });

  it("takes an answer to the page's own question whose title it cannot read, which the check reports", async () => {
    await render(onItsPage("storage", "", storage()));
    expect(ui.container.querySelector("fieldset")?.hasAttribute("disabled")).toBe(false);
  });

  it("says nothing about the review on the page that declares it", async () => {
    await render(onItsPage("storage", "Where do batches live?", storage()));
    expect(ui.container.querySelector("fieldset")?.hasAttribute("disabled")).toBe(false);
    expect(ui.container.querySelector(".tack-question-outside")).toBeNull();
  });

  it("copies its title and every option, with the recommended one marked", async () => {
    await render(storage());
    expect(interactionContext(ui.container).readable).toBe(
      "Question: Where do batches live?\n\n- In the state directory (recommended)\n- Beside the page",
    );
  });

  describe("on a page that declares it", () => {
    const declared = documentQuestions(
      [
        '<Question id="storage" title="Where?">',
        "",
        '<Question id="kept" title="How long?">',
        '  <Option value="day">A day</Option>',
        '  <Option value="month">A month</Option>',
        "</Question>",
        "",
        "Both are private.",
        "",
        '<Option value="state" recommended>State</Option>',
        '<Option value="page">Page</Option>',
        "",
        "</Question>",
      ].join("\n"),
      "/docs/plan.mdx",
    );
    const asked = () =>
      createElement(
        PageQuestions,
        { value: declared },
        createElement(
          Question,
          { id: "storage", title: "Where?" },
          createElement(
            "p",
            null,
            createElement(
              Question,
              { id: "kept", title: "How long?" },
              createElement(Option, { value: "day" }, "A day"),
              createElement(Option, { value: "month" }, "A month"),
            ),
          ),
          createElement("p", null, "Both are private."),
          createElement(Option, { value: "state", recommended: true }, "State"),
          createElement(Option, { value: "page" }, "Page"),
        ),
      );
    const texts = (selector: string) =>
      Array.from(ui.container.querySelectorAll(selector), (found) => found.textContent);

    it("shows the page's number before each title, and a letter before each option", async () => {
      await render(asked());
      expect(texts(".tack-question-title")).toEqual(["#1Where?", "#1.1How long?"]);
      expect(texts(".tack-question-options label")).toEqual([
        "a.StateRecommended",
        "b.Page",
        "a.A day",
        "b.A month",
      ]);
      expect(
        Array.from(ui.container.querySelectorAll('[role="heading"]'), (title) =>
          title.getAttribute("aria-level"),
        ),
      ).toEqual(["3", "4"]);
    });

    it("shows a question inside another after its options and comment, with its own answer", async () => {
      await render(asked());
      const outer = ui.container.querySelector('[data-question="storage"]');
      expect(Array.from(outer?.children ?? [], (part) => part.className || part.tagName)).toEqual([
        "tack-question-title",
        "tack-question-context",
        "tack-question-options",
        "TEXTAREA",
        "tack-question",
      ]);
      expect(outer?.querySelector(".tack-question-context")?.textContent).toBe("Both are private.");
      await act(async () => inputs()[0]?.click());
      await act(async () => inputs()[3]?.click());
      expect(inputs().map((input) => input.checked)).toEqual([true, false, false, true]);
    });

    it("copies the context of a question inside another with that question only", async () => {
      await render(
        createElement(
          Question,
          { id: "outer", title: "Outer?" },
          createElement(Question, { id: "inner", title: "Inner?" }, "Why inner."),
        ),
      );
      expect(interactionContext(ui.container).readable).toBe(
        "Question: Outer?\n\nQuestion: Inner?\n\nWhy inner.",
      );
    });

    it("copies numbers and letters, each question once", async () => {
      await render(asked());
      expect(interactionContext(ui.container).readable).toBe(
        [
          "Question #1: Where?",
          "Both are private.",
          "a. State (recommended)\nb. Page",
          "Question #1.1: How long?",
          "a. A day\nb. A month",
        ].join("\n\n"),
      );
    });
  });

  it("shows an Option outside a Question as its label alone", async () => {
    await render(createElement(Option, { value: "loose" }, "Loose"));
    expect(ui.container.innerHTML).toBe("Loose");
  });
});
