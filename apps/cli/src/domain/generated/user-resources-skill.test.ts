import { Schema } from "effect";
import { expect, it } from "vitest";
import { parseDocument } from "yaml";
import { SkillFrontmatterSchema, agentSkillLimits } from "../sources/catalog-schema.ts";
import { reservedSkillNames } from "./generated-skill.ts";
import {
  renderUserResourcesSkill,
  userResourcesSkillDescription,
  userResourcesSkillName,
  type UserResourcesSource,
} from "./user-resources-skill.ts";

const handbook: UserResourcesSource = {
  label: "team-handbook",
  path: "/Users/ada/src/team-handbook",
  maintainers: ["platform-team"],
  guidanceSkill: "team-handbook-guidance",
  resources: [
    {
      kind: "skill",
      name: "review",
      description: "Review a pull request\n  against the team rules.",
    },
    { kind: "agent", name: "reviewer", description: "Reviews a change in a fresh context." },
    { kind: "skill", name: "deploy", description: "Deploy the app to staging." },
  ],
};

const personal: UserResourcesSource = {
  label: "ada-skills",
  path: "/Users/ada/src/ada-skills",
  maintainers: [],
  resources: [{ kind: "skill", name: "standup", description: "Write the daily standup." }],
};

/** The frontmatter and the body of a rendered skill. */
const partsOf = (text: string) => {
  const [, frontmatter = "", body = ""] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text) ?? [];
  return { frontmatter: parseDocument(frontmatter).toJS() as unknown, body };
};

it("reserves the user's resources skill and each guidance skill, with what Tack generates each for", () => {
  expect([
    ...reservedSkillNames([
      { label: "team-handbook", guidance: [{ when: "Always.", body: "Branch first." }] },
      { label: "vendor-kit" },
    ]),
  ]).toEqual([
    [userResourcesSkillName, "the skills and agents linked for the user"],
    ["team-handbook-guidance", "the guidance of the source team-handbook"],
  ]);
});

it("lists each source of the user's resources, then each skill and agent by what it does", () => {
  const { text, inputs } = renderUserResourcesSkill([handbook, personal]);
  const { frontmatter, body } = partsOf(text);
  expect(frontmatter).toEqual({
    name: userResourcesSkillName,
    description: userResourcesSkillDescription,
  });
  expect(body).toBe(
    [
      "",
      "# Skills and agents linked for the user",
      "",
      `Tack wrote this skill at the last \`tack sync\`, from the sources below. Do not edit it: the next sync rewrites it. Inputs: \`${inputs}\`.`,
      "",
      "Each skill and agent below is linked into the user's agent folders, such as `~/.claude/skills` or `~/.agents/skills`, and reaches every project. It is a link into a Tack source: `realpath FILE` prints the real file, inside the source's folder. Editing it through the link changes the source, for everyone who links that source.",
      "",
      "Change a linked file in its source, never through a copy. The `manage-tack-sources` skill says how to add one.",
      "",
      "## ada-skills",
      "",
      "- Folder: `/Users/ada/src/ada-skills`",
      "- Maintainers: none listed",
      "- Guidance: none declared.",
      "",
      "- `standup` (skill): Write the daily standup.",
      "",
      "## team-handbook",
      "",
      "- Folder: `/Users/ada/src/team-handbook`",
      "- Maintainers: platform-team",
      "- Guidance: load the `team-handbook-guidance` skill before you edit or rely on one of these.",
      "",
      "- `reviewer` (agent): Reviews a change in a fresh context.",
      "- `deploy` (skill): Deploy the app to staging.",
      "- `review` (skill): Review a pull request against the team rules.",
      "",
    ].join("\n"),
  );
});

it("renders the same text from the same resources in any order, and records their hash", () => {
  const first = renderUserResourcesSkill([handbook, personal]);
  const reordered = renderUserResourcesSkill([
    personal,
    { ...handbook, resources: [...handbook.resources].reverse() },
  ]);
  expect(reordered).toEqual(first);
  expect(first.inputs).toMatch(/^[0-9a-f]{16}$/u);
  expect(renderUserResourcesSkill([personal]).inputs).not.toBe(first.inputs);
});

it("keeps within the limits Tack checks on an authored skill, and cuts a long description", () => {
  const long = "Reviews ".repeat(400);
  const { text } = renderUserResourcesSkill([
    { ...personal, resources: [{ kind: "agent", name: "reviewer", description: long }] },
  ]);
  const { frontmatter, body } = partsOf(text);
  expect(Schema.decodeUnknownSync(SkillFrontmatterSchema)(frontmatter).name).toBe(
    userResourcesSkillName,
  );
  const line = body.split("\n").find((entry) => entry.startsWith("- `reviewer`")) ?? "";
  expect(line.length - "- `reviewer` (agent): ".length).toBe(agentSkillLimits.description);
  expect(line).toMatch(/…$/u);
});
