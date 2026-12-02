import { describe, expect, it } from "vitest";
import { analyzeDocument } from "../source.ts";
import { optionLetter, pageQuestions } from "./questions.ts";

const page = [
  "# Plan",
  "",
  '<Question id="storage" title="Where do batches live?">',
  '  <Option value="state" recommended>In the **state** directory</Option>',
  '  <Option value="page">Beside the page</Option>',
  "</Question>",
  "",
  '<Question id="agents" title="Which agents?" multiple={true}>',
  '  <Option value="claude">Claude Code</Option> <Option value="codex">![](codex.png) Codex</Option>',
  "</Question>",
  "",
  '<Question id="name" title="What should the command be called?" />',
].join("\n");

describe("pageQuestions", () => {
  it("reads every question of the page in order, with its options and their labels", () => {
    expect(pageQuestions(page, "/docs/plan.mdx")).toEqual([
      {
        id: "storage",
        number: "1",
        title: "Where do batches live?",
        multiple: false,
        line: 3,
        options: [
          { letter: "a", value: "state", label: "In the state directory", recommended: true },
          { letter: "b", value: "page", label: "Beside the page", recommended: false },
        ],
      },
      {
        id: "agents",
        number: "2",
        title: "Which agents?",
        multiple: true,
        line: 8,
        options: [
          { letter: "a", value: "claude", label: "Claude Code", recommended: false },
          { letter: "b", value: "codex", label: "Codex", recommended: false },
        ],
      },
      {
        id: "name",
        number: "3",
        title: "What should the command be called?",
        multiple: false,
        line: 12,
        options: [],
      },
    ]);
  });

  it("numbers questions in page order, and those inside another under its number", () => {
    const source = [
      '<Question id="first" title="First?">',
      "",
      "Why the first.",
      "",
      '<Question id="first-a" title="First, a?">',
      "",
      "Why a.",
      "",
      '<Question id="first-a-i" title="First, a, i?" />',
      "",
      '<Option value="x">X</Option>',
      '<Option value="y">Y</Option>',
      "",
      "</Question>",
      "",
      '<Question id="first-b" title="First, b?" />',
      "",
      '<Option value="one">One</Option>',
      '<Option value="two">Two</Option>',
      "",
      "</Question>",
      "",
      "## A section",
      "",
      '<Callout kind="decision"><Question id="second" title="Second?" /></Callout>',
    ].join("\n");
    const questions = pageQuestions(source, "/docs/plan.mdx");
    expect(
      questions.map(({ number, id, context, options }) => [
        number,
        id,
        context,
        options.map(({ letter, value }) => `${letter} ${value}`),
      ]),
    ).toEqual([
      ["1", "first", "Why the first.", ["a one", "b two"]],
      ["1.1", "first-a", "Why a.", ["a x", "b y"]],
      ["1.1.1", "first-a-i", undefined, []],
      ["1.2", "first-b", undefined, []],
      ["2", "second", undefined, []],
    ]);
  });

  it.each([
    [0, "a"],
    [25, "z"],
    [26, "aa"],
    [51, "az"],
    [52, "ba"],
    [702, "aaa"],
  ])("letters the option at %i %s", (position, letter) => {
    expect(optionLetter(position)).toBe(letter);
  });

  it("reads a question's context as its author wrote it, apart from its options", () => {
    const source = [
      '<Question id="storage" title="Where?">',
      "  Two **stores** are possible:",
      "",
      "  - the state directory",
      "    - private",
      "",
      "  ```sh",
      "  tack state init",
      "  ```",
      "",
      '  <Option value="state">State</Option>',
      '  <Option value="page">Page</Option>',
      "",
      "  Both can move later.",
      "</Question>",
    ].join("\n");
    const [question] = pageQuestions(source, "/docs/plan.mdx");
    expect(question?.context).toBe(
      [
        "Two **stores** are possible:",
        "",
        "- the state directory",
        "  - private",
        "",
        "```sh",
        "tack state init",
        "```",
        "",
        "Both can move later.",
      ].join("\n"),
    );
    expect(question?.options.map(({ value }) => value)).toEqual(["state", "page"]);
  });

  it("reads an option written over several lines, apart from the context", () => {
    const source = [
      '<Question id="a" title="A?">',
      "  Why.",
      "",
      '  <Option value="long" recommended>',
      "    A long label",
      "  </Option>",
      "",
      '  <Option value="short">Short</Option>',
      "</Question>",
    ].join("\n");
    expect(pageQuestions(source, "/docs/plan.mdx")[0]).toMatchObject({
      context: "Why.",
      options: [
        { value: "long", label: "A long label", recommended: true },
        { value: "short", label: "Short", recommended: false },
      ],
    });
  });

  it("gives a question without context none", () => {
    expect(pageQuestions(page, "/docs/plan.mdx").map(({ context }) => context)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("reads no question from Markdown, which renders no components", () => {
    expect(pageQuestions('<Question id="a" title="A?" />', "/docs/plan.md")).toEqual([]);
  });

  it("gives each document its questions, and keeps titles and labels in its search text", () => {
    const document = analyzeDocument("/docs/plan.mdx", page, { requireTitle: false });
    expect(document.questions?.map((question) => question.id)).toEqual([
      "storage",
      "agents",
      "name",
    ]);
    expect(document.searchText).toContain("Where do batches live?");
    expect(document.searchText).toContain("Beside the page");
    const withContext = analyzeDocument(
      "/docs/plan.mdx",
      '<Question id="a" title="A?">\n  Why it **matters** here.\n</Question>',
      { requireTitle: false },
    );
    expect(withContext.searchText).toMatch(/Why it matters here\./);
  });
});
