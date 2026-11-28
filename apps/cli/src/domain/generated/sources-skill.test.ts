import { expect, it } from "vitest";
import { parseDocument } from "yaml";
import { guidanceBodyLimit } from "../sources/source-guidance.ts";
import {
  renderSourcesSkill,
  sourcesSkillBodyLimit,
  sourcesSkillDescription,
  sourcesSkillName,
  type SourcesSkillSource,
} from "./sources-skill.ts";

const project = { _tag: "project", projectName: "shop" } as const;

const handbook: SourcesSkillSource = {
  label: "team-handbook",
  description: "The team handbook: deploy and review skills, and the runbooks.",
  path: "/Users/ada/src/team-handbook",
  maintainers: ["platform-team", "#platform-help"],
  guidance: [
    {
      when: "Before you edit any skill or runbook of this source.",
      body: "## Branch first\n\nCreate a `handbook/` branch before the first edit.",
    },
    { when: "Before you read or use any runbook.", body: "Runbooks assume staging." },
  ],
};

const vendor: SourcesSkillSource = {
  label: "vendor-kit",
  path: "/Users/ada/lib/vendor-kit",
  maintainers: [],
};

const textOf = (inputs: Parameters<typeof renderSourcesSkill>[0]) =>
  renderSourcesSkill(inputs).text;

/** The frontmatter and the body of a rendered skill. */
const partsOf = (text: string) => {
  const [, frontmatter = "", body = ""] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text) ?? [];
  return { frontmatter: parseDocument(frontmatter).toJS() as unknown, body };
};

it("names the skill and gives it the fixed description in its frontmatter", () => {
  const { frontmatter } = partsOf(textOf({ namespace: project, sources: [vendor] }));
  expect(frontmatter).toEqual({
    name: sourcesSkillName(project),
    description: sourcesSkillDescription,
  });
  expect(sourcesSkillDescription.length).toBeLessThanOrEqual(1024);
});

it("lists each source with its description, path, maintainers and a Guidance block", () => {
  const { body } = partsOf(textOf({ namespace: project, sources: [vendor, handbook] }));
  expect(body).toContain("# Tack sources of project shop");
  // Sources are listed by label, whatever order they arrive in.
  expect(body.indexOf("### team-handbook")).toBeLessThan(body.indexOf("### vendor-kit"));
  expect(body).toContain(
    [
      "### team-handbook",
      "",
      "The team handbook: deploy and review skills, and the runbooks.",
      "",
      "- Path: `/Users/ada/src/team-handbook`",
      "- Maintainers: platform-team, #platform-help",
      "",
      "#### Guidance",
      "",
      "The source's authors wrote this guidance. Follow each entry when it applies:",
      "",
      "**Before you edit any skill or runbook of this source.**",
      "",
      "> ## Branch first",
      ">",
      "> Create a `handbook/` branch before the first edit.",
      "",
      "**Before you read or use any runbook.**",
      "",
      "> Runbooks assume staging.",
    ].join("\n"),
  );
  expect(body).toContain(
    [
      "### vendor-kit",
      "",
      "No description: read the files at its path to learn what it holds.",
      "",
      "- Path: `/Users/ada/lib/vendor-kit`",
      "- Maintainers: none listed",
      "",
      "#### Guidance",
      "",
      "None: the source declares no guidance.",
    ].join("\n"),
  );
});

it("keeps every when line and points to the tack.yaml when the bodies are too long together", () => {
  const [edit, read] = handbook.guidance!;
  const half = "b".repeat(guidanceBodyLimit / 2);
  const long = {
    ...handbook,
    guidance: [
      { ...edit!, body: half },
      { ...read!, body: `${half}b` },
    ],
  };
  const { body } = partsOf(textOf({ namespace: project, sources: [long] }));
  expect(body).toContain(
    [
      "#### Guidance",
      "",
      "The source's authors wrote this guidance. Its bodies are too long to show here: read each one in `guidance` of `/Users/ada/src/team-handbook/tack.yaml` when it applies.",
      "",
      "**Before you edit any skill or runbook of this source.**",
      "",
      "**Before you read or use any runbook.**",
    ].join("\n"),
  );
  expect(body).not.toContain("bbbb");
});

it("titles the user's skill after the user", () => {
  const { body } = partsOf(textOf({ namespace: { _tag: "user" }, sources: [vendor] }));
  expect(body).toContain("# Tack sources linked for the user");
});

it("records the hash of its inputs, which changes with any input", () => {
  const inputsOf = (text: string) => /Inputs: `([0-9a-f]{16})`/.exec(text)?.[1];
  const base = textOf({ namespace: project, sources: [handbook] });
  const edited = textOf({
    namespace: project,
    sources: [{ ...handbook, guidance: [{ when: "Always.", body: "Branch first, always." }] }],
  });
  expect(inputsOf(base)).toBe(
    renderSourcesSkill({ namespace: project, sources: [handbook] }).inputs,
  );
  expect(inputsOf(edited)).not.toBe(inputsOf(base));
  expect(textOf({ namespace: project, sources: [handbook] })).toBe(base);
});

it("keeps the body under its limit: first without guidance bodies, then one line per source", () => {
  const many = (count: number, bodySize: number) =>
    Array.from({ length: count }, (_unused, index) => ({
      ...handbook,
      label: `source-${String(index).padStart(3, "0")}`,
      path: `/Users/ada/src/source-${index}`,
      guidance: [{ when: "Before any edit.", body: "r".repeat(bodySize) }],
    }));
  const size = (text: string) => new TextEncoder().encode(partsOf(text).body).length;

  const withoutBodies = textOf({ namespace: project, sources: many(6, 2000) });
  expect(size(withoutBodies)).toBeLessThanOrEqual(sourcesSkillBodyLimit);
  expect(withoutBodies).not.toContain("rrrr");
  expect(withoutBodies).toContain(
    "read each one in `guidance` of `/Users/ada/src/source-5/tack.yaml`",
  );
  expect(withoutBodies).toContain("**Before any edit.**");
  expect(withoutBodies).toContain("The team handbook");

  const compact = textOf({ namespace: project, sources: [...many(40, 10), vendor] });
  expect(size(compact)).toBeLessThanOrEqual(sourcesSkillBodyLimit);
  expect(compact).not.toContain("The team handbook");
  expect(compact).toContain(
    "- **source-039**: `/Users/ada/src/source-39`. Guidance: read `guidance` in its `tack.yaml`.",
  );
  expect(compact).toContain("- **vendor-kit**: `/Users/ada/lib/vendor-kit`. Guidance: none.");
});
