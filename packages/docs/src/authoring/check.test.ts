import { describe, expect, it } from "vitest";
import { checkDocumentComponents } from "./check.ts";

const page = [
  "# Page",
  "",
  '<Callout kind="warning" title="Breaking">No aliases.</Callout>',
  "",
  '<Callout kind="danger">Bad kind.</Callout>',
  "",
  "<Tabs>",
  '  <Tab label="macOS">brew</Tab>',
  '  <Tab label="macOS">again</Tab>',
  "  <Tab>no label</Tab>",
  "</Tabs>",
  "",
  '<Tabs><Tab label="Only">one</Tab></Tabs>',
  "",
  '<Tab label="Loose">outside</Tab>',
  "",
  'A <Term title="A folder Tack reads">source</Term> and a <Term>bare</Term> one.',
].join("\n");

describe("checkDocumentComponents", () => {
  it("counts the author components and finds each misuse by file and line", () => {
    const report = checkDocumentComponents(page, "/docs/page.mdx");
    expect(report.components).toBe(11);
    expect(report.findings).toEqual([
      {
        path: "/docs/page.mdx",
        line: 5,
        component: "Callout",
        message: 'Callout kind "danger" is not one of note, tip, warning, decision',
      },
      {
        path: "/docs/page.mdx",
        line: 9,
        component: "Tab",
        message: 'Tab label "macOS" is used twice in the same Tabs',
      },
      {
        path: "/docs/page.mdx",
        line: 10,
        component: "Tab",
        message: 'a Tab needs a label, such as label="macOS"',
      },
      {
        path: "/docs/page.mdx",
        line: 13,
        component: "Tabs",
        message: "Tabs needs at least two Tab children; one alternative is just content",
      },
      {
        path: "/docs/page.mdx",
        line: 15,
        component: "Tab",
        message: "a Tab only works inside Tabs",
      },
      {
        path: "/docs/page.mdx",
        line: 17,
        component: "Term",
        message: 'a Term needs its definition, such as title="A folder Tack reads"',
      },
    ]);
  });

  it("counts only the Tab children of Tabs, past a code block between them", () => {
    const source = [
      "<Tabs>",
      '  <Tab label="npm">npm</Tab>',
      "",
      "  ```sh",
      "  npm install --global @tackup/cli",
      "  ```",
      "",
      '  <Tab label="Bun">bun</Tab>',
      "</Tabs>",
    ].join("\n");
    expect(checkDocumentComponents(source, "/docs/tabs.mdx")).toEqual({
      components: 3,
      findings: [],
    });
  });

  it("refuses Rspress theme and runtime imports but Callout, and names the Tack component", () => {
    const imports = [
      'import { Callout, Tabs, Badge } from "@rspress/core/theme";',
      'import { useLocation } from "@rspress/core/runtime";',
      'import * as theme from "@rspress/core/theme";',
      'import { Callout as Note } from "@rspress/core/theme";',
      'import { Term } from "@tackup/docs";',
      "",
      "# Page",
    ].join("\n");

    expect(checkDocumentComponents(imports, "/docs/page.mdx").findings).toEqual([
      {
        path: "/docs/page.mdx",
        line: 1,
        component: "import",
        message:
          'the reader does not provide Tabs from "@rspress/core/theme"; use Tabs from "@tackup/docs"',
      },
      {
        path: "/docs/page.mdx",
        line: 1,
        component: "import",
        message:
          'the reader does not provide Badge from "@rspress/core/theme"; use Markdown or a component from "@tackup/docs"',
      },
      {
        path: "/docs/page.mdx",
        line: 2,
        component: "import",
        message:
          'the reader does not provide "@rspress/core/runtime": a document cannot use Rspress\'s router or page data; link documents with Markdown links',
      },
      {
        path: "/docs/page.mdx",
        line: 3,
        component: "import",
        message:
          'the reader provides only Callout from "@rspress/core/theme"; import Tack\'s components from "@tackup/docs"',
      },
    ]);
  });

  it("checks no Markdown, which renders no components", () => {
    expect(checkDocumentComponents('<Callout kind="danger" />', "/docs/a.md")).toEqual({
      components: 0,
      findings: [],
    });
  });
});

describe("checkDocumentComponents on questions", () => {
  const questions = [
    '<Question id="storage" title="Where do batches live?">',
    '  <Option value="state" recommended>In the state directory</Option>',
    '  <Option value="page">Beside the page</Option>',
    "</Question>",
    "",
    '<Question id="agents" title="Which agents?" multiple>',
    '  <Option value="claude" recommended>Claude Code</Option>',
    '  <Option value="codex" recommended>Codex</Option>',
    "</Question>",
    "",
    '<Question id="name" title="What should the command be called?" />',
  ].join("\n");

  it("passes a single-choice, a multiple-choice and a free-answer question", () => {
    expect(checkDocumentComponents(questions, "/docs/plan.mdx")).toEqual({
      components: 7,
      findings: [],
    });
  });

  it.each([
    {
      misuse: "no id",
      source: '<Question title="Where?" />',
      message: 'a Question needs a slug id, such as id="storage"',
    },
    {
      misuse: "an id that is not a slug",
      source: '<Question id="Where Now" title="Where?" />',
      message: 'a Question needs a slug id, such as id="storage"',
    },
    {
      misuse: "no title",
      source: '<Question id="where" />',
      message: 'a Question needs its title, such as title="Where do batches live?"',
    },
    {
      misuse: "one option",
      source: '<Question id="where" title="Where?">\n  <Option value="a">A</Option>\n</Question>',
      message: "a Question needs no Option (a free answer) or at least two",
    },
    {
      misuse: "an option without a value",
      source:
        '<Question id="where" title="Where?">\n  <Option value="a">A</Option>\n  <Option>B</Option>\n</Question>',
      message: 'every Option needs a value, such as value="state"',
    },
    {
      misuse: "an option value used twice",
      source:
        '<Question id="where" title="Where?">\n  <Option value="a">A</Option>\n  <Option value="a">B</Option>\n</Question>',
      message: 'Question "where" uses an Option value twice',
    },
    {
      misuse: "two recommendations on a single choice",
      source:
        '<Question id="where" title="Where?">\n  <Option value="a" recommended>A</Option>\n  <Option value="b" recommended>B</Option>\n</Question>',
      message: "a single-choice Question recommends at most one Option",
    },
  ])("finds a Question with $misuse on its line", ({ source, message }) => {
    expect(checkDocumentComponents(`# Plan\n\n${source}`, "/docs/plan.mdx").findings).toEqual([
      { path: "/docs/plan.mdx", line: 3, component: expect.any(String), message },
    ]);
  });

  it("passes a question whose context comes before, between or after its options", () => {
    const source = [
      '<Question id="where" title="Where?">',
      "  Two stores are possible.",
      "",
      '  <Callout kind="note">Both are private.</Callout>',
      "",
      '  <Option value="a">A</Option>',
      '  <Option value="b">B</Option>',
      "",
      "  - A list after them",
      "</Question>",
    ].join("\n");
    expect(checkDocumentComponents(source, "/docs/plan.mdx").findings).toEqual([]);
  });

  it.each([
    ["in a paragraph with context", '  Pick <Option value="b">B</Option> if unsure.'],
    ["inside another component", '  <Callout><Option value="b">B</Option></Callout>'],
    ["inside a list", '  - <Option value="b">B</Option>'],
  ])("finds an Option %s, which the question could not show apart", (_, line) => {
    const source = [
      '<Question id="where" title="Where?">',
      '  <Option value="a">A</Option>',
      "",
      line,
      "",
      "</Question>",
    ].join("\n");
    expect(checkDocumentComponents(source, "/docs/plan.mdx").findings).toEqual([
      {
        path: "/docs/plan.mdx",
        line: 4,
        component: "Option",
        message: "an Option goes directly in its Question, with a blank line before and after",
      },
    ]);
  });

  it("passes a question inside another, which has its own options", () => {
    const source = [
      '<Question id="outer" title="Outer?">',
      "",
      '<Question id="inner" title="Inner?">',
      '  <Option value="a">A</Option>',
      '  <Option value="b">B</Option>',
      "</Question>",
      "",
      "</Question>",
    ].join("\n");
    expect(checkDocumentComponents(source, "/docs/plan.mdx").findings).toEqual([]);
  });

  it("counts only a question's own options, not those of a question inside it", () => {
    const source = [
      '<Question id="outer" title="Outer?">',
      '  <Option value="only">Only</Option>',
      "",
      '  <Question id="inner" title="Inner?">',
      '    <Option value="a">A</Option>',
      '    <Option value="b">B</Option>',
      "  </Question>",
      "</Question>",
    ].join("\n");
    expect(checkDocumentComponents(source, "/docs/plan.mdx").findings).toEqual([
      {
        path: "/docs/plan.mdx",
        line: 1,
        component: "Question",
        message: "a Question needs no Option (a free answer) or at least two",
      },
    ]);
  });

  it.each([
    ["in a paragraph with context", '  See <Question id="inner" title="Inner?" /> first.'],
    ["inside another component", '  <Callout><Question id="inner" title="Inner?" /></Callout>'],
    ["inside an Option", '  <Option value="c">C <Question id="inner" title="Inner?" /></Option>'],
  ])("finds a Question %s of another, which could not show it apart", (_, line) => {
    const source = [
      '<Question id="outer" title="Outer?">',
      '  <Option value="a">A</Option>',
      '  <Option value="b">B</Option>',
      "",
      line,
      "",
      "</Question>",
    ].join("\n");
    expect(checkDocumentComponents(source, "/docs/plan.mdx").findings).toEqual([
      {
        path: "/docs/plan.mdx",
        line: 5,
        component: "Question",
        message:
          "a Question inside another goes directly in it, with a blank line before and after",
      },
    ]);
  });

  it.each([
    [
      "a blank title",
      '<Question id="q" title="  " />',
      "Question",
      'a Question needs its title, such as title="Where do batches live?"',
    ],
    [
      "no label",
      '<Question id="q" title="T?">\n<Option value="a" />\n<Option value="b">B</Option>\n</Question>',
      "Option",
      "every Option needs its label, as text inside it",
    ],
    [
      "a label the batch cannot hold",
      '<Question id="q" title="T?">\n<Option value="a">{label}</Option>\n<Option value="b">B</Option>\n</Question>',
      "Option",
      "every Option needs its label, as text inside it",
    ],
    [
      "multiple as a string",
      '<Question id="q" title="T?" multiple="true" />',
      "Question",
      "multiple is written alone, or as {true} or {false}",
    ],
    [
      "a computed recommended",
      '<Question id="q" title="T?">\n<Option value="a" recommended={yes}>A</Option>\n<Option value="b">B</Option>\n</Question>',
      "Option",
      "recommended is written alone, or as {true} or {false}",
    ],
    [
      "spread attributes",
      '<Question id="q" title="T?" {...props} />',
      "Question",
      "a Question takes its attributes one by one, not spread",
    ],
    [
      "spread option attributes",
      '<Question id="q" title="T?">\n<Option value="a" {...props}>A</Option>\n<Option value="b">B</Option>\n</Question>',
      "Option",
      "an Option takes its attributes one by one, not spread",
    ],
    [
      "a place inside a sentence",
      'Decide <Question id="q" title="T?" /> now.',
      "Question",
      "a Question goes on its own, with a blank line before and after",
    ],
    [
      "a place inside an expression",
      '{ready && <Question id="q" title="T?" />}',
      "Question",
      "a Question goes in the document itself, not in an expression",
    ],
    [
      "a place inside an attribute",
      '<Callout title={<Question id="q" title="T?" />}>x</Callout>',
      "Question",
      "a Question goes in the document itself, not in an expression",
    ],
    [
      "a place inside a spread",
      '<Callout {...{ title: <Question id="q" title="T?" /> }}>x</Callout>',
      "Question",
      "a Question goes in the document itself, not in an expression",
    ],
    [
      "a place inside an export",
      'export const Ask = () => <Question id="q" title="T?" />',
      "Question",
      "a Question goes in the document itself, not in an expression",
    ],
    [
      "options from an expression",
      '<Question id="q" title="T?">\n{all.map((v) => <Option value={v}>{v}</Option>)}\n</Question>',
      "Option",
      "an Option goes in the document itself, not in an expression",
    ],
    [
      "an option inside an option",
      '<Question id="q" title="T?">\n<Option value="a">A <Option value="x">X</Option></Option>\n<Option value="b">B</Option>\n</Question>',
      "Option",
      "an Option goes directly in its Question, with a blank line before and after",
    ],
  ])("finds %s", (_, source, component, message) => {
    const { findings } = checkDocumentComponents(source, "/docs/plan.mdx");
    expect(findings.map((found) => [found.component, found.message])).toEqual([
      [component, message],
    ]);
  });

  it("passes flags written as expressions, and comments beside options", () => {
    const source = [
      '<Question id="q" title="T?" multiple={false}>',
      "{/* for the author */}",
      "{ready && <b>Ready</b>}",
      "",
      '<Option value="a" recommended={true}>A</Option> {/* default */}',
      '<Option value="b" recommended={false}>B</Option>',
      "</Question>",
    ].join("\n");
    expect(checkDocumentComponents(source, "/docs/plan.mdx").findings).toEqual([]);
  });

  it("finds an id used twice and an Option outside a Question, each on its own line", () => {
    const source = [
      '<Question id="where" title="Where?" />',
      "",
      '<Question id="where" title="Where again?" />',
      "",
      '<Option value="loose">Loose</Option>',
    ].join("\n");
    expect(checkDocumentComponents(source, "/docs/plan.mdx").findings).toEqual([
      {
        path: "/docs/plan.mdx",
        line: 3,
        component: "Question",
        message: 'Question id "where" is used twice in the document',
      },
      {
        path: "/docs/plan.mdx",
        line: 5,
        component: "Option",
        message: "an Option only works inside a Question",
      },
    ]);
  });
});
