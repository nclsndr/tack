import { describe, expect, it } from "vitest";
import { compileFailure, failureText, parseFailure } from "./failure.ts";

const page = [
  "---",
  "title: Introduction",
  "---",
  "",
  "# Introduction",
  "",
  "![Release flow](./release-flow.png)",
].join("\n");
const sources: Record<string, string> = { "/docs/intro.mdx": page };
const source = (path: string) => sources[path];

describe("compileFailure", () => {
  it("finds a missing import of a page on the saved line that names it, not the compiled one", () => {
    const failure = compileFailure(
      [
        {
          message:
            "\u001b[31m  × Module not found: Can't resolve './release-flow.png' in '/docs'\u001b[39m\n   ╭─[3:0]\n 3 │ import image0 from \"./release-flow.png\";",
          moduleIdentifier:
            "/node_modules/swc-loader.js??ruleSet[1]!/node_modules/mdx-loader.js!/docs/intro.mdx",
          loc: "3:1-41",
        },
      ],
      source,
    );

    expect(failure).toEqual({
      file: "/docs/intro.mdx",
      line: 7,
      summary: "Module not found: Can't resolve './release-flow.png'",
    });
  });

  it("takes an MDX error's own position, and a script's location as is", () => {
    expect(
      compileFailure(
        [
          {
            message: "MDX compile error: Expected a closing tag for `<Note>` (13:68-13:74)",
            moduleIdentifier: "/docs/guide.mdx",
          },
        ],
        source,
      ),
    ).toMatchObject({ file: "/docs/guide.mdx", line: 13 });
    expect(
      compileFailure(
        [{ message: "  × Expression expected", moduleIdentifier: "/docs/badge.tsx", loc: "4:1" }],
        source,
      ),
    ).toEqual({ file: "/docs/badge.tsx", line: 4, summary: "Expression expected" });
  });

  it("keeps what failed when no file or line can be told", () => {
    expect(compileFailure([{ message: "ERROR in ./x\nSomething broke" }], source)).toEqual({
      summary: "Something broke",
    });
    expect(
      compileFailure(
        [
          {
            message: "× Module not found: Can't resolve './gone.png'",
            moduleIdentifier: "/docs/a.md",
          },
        ],
        source,
      ),
    ).toEqual({
      file: "/docs/a.md",
      line: undefined,
      summary: "Module not found: Can't resolve './gone.png'",
    });
    expect(compileFailure([], source).summary).toBe("The reader could not compile a saved file.");
  });
});

describe("failureText and parseFailure", () => {
  it("reads back the file, the line and the summary the engine wrote", () => {
    const failure = { file: "/docs/intro.mdx", line: 7, summary: "Module not found" };

    expect(parseFailure(failureText(failure, "the full report"))).toEqual(failure);
    expect(parseFailure(failureText({ file: "/docs/a.md", summary: "Broken" }))).toEqual({
      file: "/docs/a.md",
      summary: "Broken",
    });
  });

  it("names no file for a failure written another way", () => {
    expect(parseFailure("The corpus could not load.\nmore")).toEqual({
      summary: "The corpus could not load.",
    });
  });
});
