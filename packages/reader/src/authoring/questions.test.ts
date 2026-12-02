import { describe, expect, it } from "vitest";
import { analyzeDocument } from "../source.ts";
import { pageQuestions } from "./questions.ts";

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
        title: "Where do batches live?",
        multiple: false,
        line: 3,
        options: [
          { value: "state", label: "In the state directory", recommended: true },
          { value: "page", label: "Beside the page", recommended: false },
        ],
      },
      {
        id: "agents",
        title: "Which agents?",
        multiple: true,
        line: 8,
        options: [
          { value: "claude", label: "Claude Code", recommended: false },
          { value: "codex", label: "Codex", recommended: false },
        ],
      },
      {
        id: "name",
        title: "What should the command be called?",
        multiple: false,
        line: 12,
        options: [],
      },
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
  });
});
