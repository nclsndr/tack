import { describe, expect, it } from "vitest";
import { readFrontmatter } from "./frontmatter.ts";

const path = "/docs/guide.md";
const read = (lines: readonly string[]) =>
  readFrontmatter(["---", ...lines, "---", "", "# Guide", ""].join("\n"), path);

describe("readFrontmatter", () => {
  it.each([
    { case: "a full block", lines: ["title: Plan", "type: guide", "status: live"] },
    { case: "padded text", lines: ['title: " Plan "', "type: guide ", 'status: "live "'] },
    { case: "an unknown field", lines: ["title: Plan", "type: guide", "status: live", "x: [1]"] },
  ])("reads each field of $case", ({ lines }) => {
    expect(read(lines)).toEqual({
      fields: { title: "Plan", type: "guide", status: "live", tags: [] },
      findings: [],
    });
  });

  it.each([
    ["title: 2026", { title: "2026", tags: [] }],
    ["title: 1.10", { title: "1.10", tags: [] }],
    ["title: 0x10", { title: "0x10", tags: [] }],
    ["status: true", { status: "true", tags: [] }],
    ["title: 2026-12-29", { title: "2026-12-29", tags: [] }],
    ["layout: wide", { layout: "wide", tags: [] }],
    ["tags: ops", { tags: ["ops"] }],
    ["tags: 2026", { tags: ["2026"] }],
    ["tags: [ops, 1.10, true]", { tags: ["ops", "1.10", "true"] }],
    ["x-shared: &team ops\ntags: [*team]\ntype: *team", { type: "ops", tags: ["ops"] }],
  ])("reads the clear value of %j as text", (line, fields) => {
    expect(read([line])).toEqual({ fields, findings: [] });
  });

  it.each([
    "title:",
    "title: null",
    "title: ~",
    'title: ""',
    'type: "  "',
    "tags:",
    "tags: []",
    "tags: [null]",
    'tags: ["", ~]',
    "tags:\n  -",
  ])("counts the empty value of %j as absent", (line) => {
    expect(read([line])).toEqual({ fields: { tags: [] }, findings: [] });
  });

  it("finds nothing in a document without frontmatter, or with an empty one", () => {
    const nothing = { fields: { tags: [] }, findings: [] };
    expect(readFrontmatter("# Guide\n", path)).toEqual(nothing);
    expect(readFrontmatter("---\n---\n\n# Guide\n", path)).toEqual(nothing);
    expect(read(["# only a comment"])).toEqual(nothing);
  });

  it("ignores a field that cannot be read, names its line, and keeps the others", () => {
    expect(
      read(["type: guide", "title:", "  main: Plan", "status: [live]", "layout: {a: 1}"]),
    ).toEqual({
      fields: { type: "guide", tags: [] },
      findings: [
        { path, line: 3, message: "title must be text, so it is ignored" },
        { path, line: 5, message: "status must be text, so it is ignored" },
        { path, line: 6, message: "layout must be text, so it is ignored" },
      ],
    });
  });

  it("ignores only the tags that cannot be read", () => {
    expect(read(["tags:", "  - ops", "  - name: cli", "  - [a]", "  - docs"])).toEqual({
      fields: { tags: ["ops", "docs"] },
      findings: [
        { path, line: 4, message: "tags[1] must be text, so it is ignored" },
        { path, line: 5, message: "tags[2] must be text, so it is ignored" },
      ],
    });
    expect(read(["tags: {ops: true}"])).toEqual({
      fields: { tags: [] },
      findings: [
        { path, line: 2, message: "tags must be text or a list of text, so it is ignored" },
      ],
    });
  });

  it.each([
    {
      case: "invalid YAML",
      lines: ["type: guide", "title: Tack: the plan"],
      line: 3,
      reason: "Nested mappings are not allowed in compact mappings",
    },
    {
      case: "an unclosed list",
      lines: ["title: [Plan"],
      line: 2,
      reason: "Flow sequence in block collection must be sufficiently indented and end with a ]",
    },
    {
      case: "a repeated key",
      lines: ["title: One", "type: guide", "title: Two"],
      line: 4,
      reason: 'The key "title" appears twice, at lines 2 and 4. Keep one of them.',
    },
  ])("keeps no metadata of $case, and says why once", ({ lines, line, reason }) => {
    expect(read(lines)).toEqual({
      fields: { tags: [] },
      findings: [
        {
          path,
          line,
          message: `the frontmatter cannot be read, so it is ignored: ${reason}`,
        },
      ],
    });
  });

  it.each(["just text", "- a list", "42"])("keeps no metadata of the frontmatter %j", (line) => {
    expect(read([line])).toEqual({
      fields: { tags: [] },
      findings: [
        {
          path,
          line: 2,
          message:
            "the frontmatter cannot be read, so it is ignored: it must hold fields, such as title: Guide",
        },
      ],
    });
  });

  it("reads the frontmatter of an MDX document at the lines of its file", () => {
    expect(
      readFrontmatter(
        "---\r\ntitle: Guide\r\ntags: {a: 1}\r\n---\r\n\r\n<Icon />\r\n",
        "/docs/a.mdx",
      ),
    ).toMatchObject({ fields: { title: "Guide" }, findings: [{ line: 3 }] });
  });
});
