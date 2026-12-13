import { Schema } from "effect";
import { expect, it } from "vitest";
import { SkillFrontmatterSchema, agentSkillLimits } from "../sources/catalog-schema.ts";
import { partsOf } from "./skill-text.test-support.ts";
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
  guidanceSkill: "team-handbook-guidance-tk",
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
      "- Guidance: load the `team-handbook-guidance-tk` skill before you edit or rely on one of these.",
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

it("keeps within the limits Tack checks on an authored skill, and quotes a description past them whole in its body", () => {
  // An agent's description past the characters of a skill's, which its source warns about: it
  // lands in the body, which has no limit, never in the skill's own description.
  const long = `${"Reviews a change. ".repeat(61)}Ends here.`;
  const { text } = renderUserResourcesSkill([
    { ...personal, resources: [{ kind: "agent", name: "writer", description: long }] },
  ]);
  const { frontmatter, body } = partsOf(text);
  expect(Schema.decodeUnknownSync(SkillFrontmatterSchema)(frontmatter)).toMatchObject({
    name: userResourcesSkillName,
    description: userResourcesSkillDescription,
  });
  expect(long.length).toBeGreaterThan(agentSkillLimits.description);
  expect(body.split("\n")).toContain(`- \`writer\` (agent): ${long}`);
});
