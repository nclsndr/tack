import { expect, it } from "vitest";
import { parseDocument } from "yaml";
import { guidanceBodyLimit } from "../sources/source-guidance.ts";
import {
  guidanceSkillDescription,
  guidanceSkillNameOf,
  renderGuidanceSkill,
  renderSourcesSkill,
  reservedSkillNames,
  skillDescriptionLimit,
  sourcesSkillBodyLimit,
  sourcesSkillDescription,
  sourcesSkillName,
  type GuidedSkillSource,
  type SourcesSkillSource,
} from "./sources-skill.ts";

const project = { _tag: "project", projectName: "shop" } as const;
const user = { _tag: "user" } as const;

const docs = [
  { name: "runbooks", path: ".tack/docs/0b7e4c1a/runbooks" },
  { name: "guides", path: ".tack/docs/0b7e4c1a/guides" },
];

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

it.each([project, user])(
  "names the $_tag skill and gives it its fixed description",
  (namespace) => {
    const { frontmatter } = partsOf(textOf({ namespace, sources: [vendor] }));
    expect(frontmatter).toEqual({
      name: sourcesSkillName(namespace),
      description: sourcesSkillDescription(namespace),
    });
    expect(sourcesSkillDescription(namespace).length).toBeLessThanOrEqual(1024);
    // The description opens with when to read the skill, with the other sources skill: before an
    // agent reads or follows a linked resource, not only before it edits or adds one, and alongside
    // that resource.
    expect(sourcesSkillDescription(namespace)).toMatch(
      /^Read this skill and(?: tack-user-sources|, when the project has one, tack-sources) before you read, follow, edit or add any skill, agent or /,
    );
    expect(sourcesSkillDescription(project, true)).toMatch(
      /^Read this skill and tack-user-sources before you read, follow, edit or add any skill or agent, /,
    );
    expect(sourcesSkillDescription(namespace)).toContain("and read both alongside that skill");
  },
);

it("asks for both sources skills, whichever namespace an agent starts from", () => {
  for (const withoutMounts of [false, true])
    expect(sourcesSkillDescription(project, withoutMounts)).toMatch(
      /^Read this skill and tack-user-sources /,
    );
  expect(sourcesSkillDescription(user)).toMatch(
    /^Read this skill and, when the project has one, tack-sources /,
  );
});

it.each([
  { namespace: project, withoutMounts: false },
  { namespace: project, withoutMounts: true },
  { namespace: user, withoutMounts: false },
])(
  "says why the $namespace._tag skill matters before a linked skill is followed (without mounts: $withoutMounts)",
  ({ namespace, withoutMounts }) => {
    expect(sourcesSkillDescription(namespace, withoutMounts)).toContain(
      "whose guidance can change how to apply it, such as which source wins when two disagree",
    );
  },
);

it("tells the project skill from the user's one by their descriptions", () => {
  expect(sourcesSkillDescription(project)).not.toBe(sourcesSkillDescription(user));
  expect(sourcesSkillDescription(project)).toContain(".tack/docs");
  expect(sourcesSkillDescription(project)).toContain("find -type f, grep -r and git ls-files");
  expect(sourcesSkillDescription(user)).not.toContain(".tack/docs");
  expect(sourcesSkillDescription(user)).toContain("linked for the user");
});

it("names each docs mount of a project source, and how to reach the files behind it", () => {
  const { body } = partsOf(textOf({ namespace: project, sources: [{ ...handbook, docs }] }));
  expect(body).toContain(
    "- Docs mounts: `runbooks` at `.tack/docs/0b7e4c1a/runbooks`, `guides` at `.tack/docs/0b7e4c1a/guides`",
  );
  expect(body).toContain(
    "Each docs mount is a symbolic link to a folder of its source, in a folder named after the source's label: `find -type f`, `grep -r` and `git ls-files` do not enter it.",
  );
  expect(body).toContain("`tack-user-sources`");
  const { body: userBody } = partsOf(textOf({ namespace: user, sources: [handbook] }));
  expect(userBody).not.toContain(".tack/docs");
  expect(userBody).not.toContain("Docs mounts");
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
  const { body } = partsOf(textOf({ namespace: user, sources: [vendor] }));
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

it("keeps the body under its limit, showing less of the largest sources first", () => {
  const many = (count: number, bodySize: number) =>
    Array.from({ length: count }, (_unused, index) => ({
      ...handbook,
      label: `source-${String(index).padStart(3, "0")}`,
      path: `/Users/ada/src/source-${index}`,
      guidance: [{ when: "Before any edit.", body: "r".repeat(bodySize) }],
    }));
  const size = (text: string) => new TextEncoder().encode(partsOf(text).body).length;

  // Only the largest source goes by reference; the others keep their bodies.
  const [large = handbook] = many(1, 2000);
  const others = many(5, 0)
    .slice(1)
    .map((source) => ({
      ...source,
      guidance: [{ when: "Before any read.", body: "s".repeat(1200) }],
    }));
  const mixed = textOf({ namespace: project, sources: [large, ...others] });
  expect(size(mixed)).toBeLessThanOrEqual(sourcesSkillBodyLimit);
  expect(mixed).not.toContain("rrrr");
  expect(mixed).toContain("read each one in `guidance` of `/Users/ada/src/source-0/tack.yaml`");
  expect(mixed.split("s".repeat(1200)).length - 1).toBe(4);

  // Among equal sources, the last ones show less first.
  const equal = textOf({ namespace: project, sources: many(6, 2000) });
  expect(size(equal)).toBeLessThanOrEqual(sourcesSkillBodyLimit);
  expect(equal).toContain("read each one in `guidance` of `/Users/ada/src/source-5/tack.yaml`");
  expect(equal).not.toContain("read each one in `guidance` of `/Users/ada/src/source-0/tack.yaml`");
  expect(equal).toContain("**Before any edit.**");
  expect(equal).toContain("The team handbook");

  // Past that, a source shows one line and its when lines, and its docs mounts.
  const compact = textOf({
    namespace: project,
    sources: [...many(40, 10), vendor],
  });
  expect(size(compact)).toBeLessThanOrEqual(sourcesSkillBodyLimit);
  expect(compact).toContain(
    [
      "- **source-039**: `/Users/ada/src/source-39`. Guidance: read each body in `guidance` of its `tack.yaml` when it applies:",
      "  - Before any edit.",
    ].join("\n"),
  );
  // The smallest source keeps its section.
  expect(compact).toContain("### vendor-kit");

  // Only when the when lines themselves do not fit does a source keep one bare line.
  const crowded = textOf({
    namespace: project,
    sources: [
      ...many(30, 10).map((source) => ({
        ...source,
        docs: docs.slice(0, 1),
        guidance: Array.from({ length: 4 }, (_unused, index) => ({
          when: `Before you edit file ${index} of this source, which it keeps for the team.`,
          body: "Branch first.",
        })),
      })),
      { ...vendor, description: "A vendor kit. ".repeat(80) },
    ],
  });
  expect(crowded).toContain("- **vendor-kit**: `/Users/ada/lib/vendor-kit`. Guidance: none.");
  expect(size(crowded)).toBeLessThanOrEqual(sourcesSkillBodyLimit);
  expect(crowded).toContain(
    [
      "- **source-000**: `/Users/ada/src/source-0`. Docs mounts: `runbooks` at `.tack/docs/0b7e4c1a/runbooks`. Guidance: read each body in `guidance` of its `tack.yaml` when it applies:",
      "  - Before you edit file 0 of this source, which it keeps for the team.",
    ].join("\n"),
  );
  expect(crowded).toContain(
    "- **source-029**: `/Users/ada/src/source-29`. Docs mounts: `runbooks` at `.tack/docs/0b7e4c1a/runbooks`. Guidance: read `guidance` in its `tack.yaml`.",
  );

  // Past that, every source keeps its bare line, the one body that names them all.
  const most = textOf({
    namespace: project,
    sources: [...many(80, 10).map((source) => ({ ...source, docs })), vendor],
  });
  expect(most).toContain("- **vendor-kit**: `/Users/ada/lib/vendor-kit`. Guidance: none.");
  expect(size(most)).toBeGreaterThan(sourcesSkillBodyLimit);
  expect(most).toContain(
    "- **source-000**: `/Users/ada/src/source-0`. Docs mounts: `runbooks` at `.tack/docs/0b7e4c1a/runbooks`, `guides` at `.tack/docs/0b7e4c1a/guides`. Guidance: read `guidance` in its `tack.yaml`.",
  );
});

const guidedHandbook: GuidedSkillSource = { ...handbook, guidance: handbook.guidance ?? [] };

it("names a guidance skill after a source with guidance whose label names it alone", () => {
  const { guidance } = guidedHandbook;
  expect(guidanceSkillNameOf({ label: "team-handbook", guidance })).toBe("team-handbook-guidance");
  // No guidance, no label, a label two sources share, or a name past 64 characters: no skill.
  expect(guidanceSkillNameOf({ label: "vendor-kit" })).toBeUndefined();
  expect(guidanceSkillNameOf({ guidance })).toBeUndefined();
  expect(
    guidanceSkillNameOf({ label: "team-handbook", labelOrigin: "clashing", guidance }),
  ).toBeUndefined();
  expect(guidanceSkillNameOf({ label: "a".repeat(56), guidance })).toBeUndefined();
  expect(guidanceSkillNameOf({ label: "a".repeat(55), guidance })).toBe(
    `${"a".repeat(55)}-guidance`,
  );
});

it("reserves the sources skills' names and each guidance skill's name, with what each is for", () => {
  expect([
    ...reservedSkillNames([
      { label: "team-handbook", guidance: guidedHandbook.guidance },
      { label: "vendor-kit" },
    ]),
  ]).toEqual([
    ["tack-sources", "each project"],
    ["tack-user-sources", "the user"],
    ["team-handbook-guidance", "the guidance of the source team-handbook"],
  ]);
});

it("describes a guidance skill by its source and each when line, within the 1,024 characters", () => {
  expect(guidanceSkillDescription(guidedHandbook)).toBe(
    "Guidance of the Tack source team-handbook, behind the skills, agents and docs linked from it: The team handbook: deploy and review skills, and the runbooks. Load it before you edit any skill or runbook of this source; before you read or use any runbook.",
  );
  // A when line that opens with an acronym keeps its case.
  expect(
    guidanceSkillDescription({
      ...vendor,
      guidance: [{ when: "API changes need a review.", body: "Ask first." }],
    }),
  ).toBe(
    "Guidance of the Tack source vendor-kit, behind the skills, agents and docs linked from it: Load it API changes need a review.",
  );
  // Past the limit, the source's description is cut first, and every when line stays.
  const long = guidanceSkillDescription({
    ...guidedHandbook,
    description: "A handbook ".repeat(120),
  });
  expect(long).toHaveLength(skillDescriptionLimit);
  expect(long).toMatch(
    /^Guidance of the Tack source team-handbook, behind the skills, agents and docs linked from it: A handbook A handbook .+… Load it before you edit any skill or runbook of this source; before you read or use any runbook\.$/u,
  );
  // When lines too long on their own leave no room for the description, and lose their end.
  const whens = guidanceSkillDescription({
    ...guidedHandbook,
    guidance: [{ when: "Before you edit a file ".repeat(60), body: "Branch first." }],
  });
  expect(whens).toHaveLength(skillDescriptionLimit);
  // A cut never splits a character in two, wherever it falls.
  for (const description of ["🧭".repeat(600), `x${"🧭".repeat(600)}`]) {
    const emoji = guidanceSkillDescription({ ...guidedHandbook, description });
    expect(emoji.length).toBeLessThanOrEqual(skillDescriptionLimit);
    expect(emoji).toMatch(/🧭… Load it before/u);
  }
  expect(whens).not.toContain("The team handbook");
  expect(whens).toMatch(/…$/u);
});

it("renders a guidance skill as its source's section and one pointer to the sources skill", () => {
  const { text, inputs } = renderGuidanceSkill({
    namespace: project,
    name: "team-handbook-guidance",
    source: { ...guidedHandbook, docs },
  });
  const { frontmatter, body } = partsOf(text);
  expect(frontmatter).toEqual({
    name: "team-handbook-guidance",
    description: guidanceSkillDescription(guidedHandbook),
  });
  expect(body).toBe(
    [
      "",
      "# Guidance of the Tack source team-handbook",
      "",
      `Tack wrote this skill at the last \`tack sync\`, from the \`tack.yaml\` of this source. Do not edit it: the next sync rewrites it. Inputs: \`${inputs}\`.`,
      "",
      "The team handbook: deploy and review skills, and the runbooks.",
      "",
      "- Path: `/Users/ada/src/team-handbook`",
      "- Maintainers: platform-team, #platform-help",
      "- Docs mounts: `runbooks` at `.tack/docs/0b7e4c1a/runbooks`, `guides` at `.tack/docs/0b7e4c1a/guides`",
      "",
      "## Guidance",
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
      "",
      "The `tack-sources` skill lists every other source linked here, and what to do before you read, use, edit or add a file linked from one.",
      "",
    ].join("\n"),
  );
  expect(
    renderGuidanceSkill({ namespace: user, name: "team-handbook-guidance", source: guidedHandbook })
      .text,
  ).toContain("The `tack-user-sources` skill lists every other source linked here");
});
