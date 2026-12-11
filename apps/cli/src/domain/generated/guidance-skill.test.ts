import { Schema } from "effect";
import { expect, it } from "vitest";
import { portableNameMaxLength } from "@tackup/definitions";
import { SkillFrontmatterSchema, agentSkillLimits } from "../sources/catalog-schema.ts";
import { guidanceBodyLimit } from "../sources/source-guidance.ts";
import {
  guidanceSkillOf,
  guidanceSkillSuffix,
  guidanceSkillWarnings,
  renderGuidanceSkill,
  type GuidanceSkillSource,
} from "./guidance-skill.ts";
import { partsOf } from "./skill-text.test-support.ts";

const docs = [
  { name: "runbooks", path: ".tack/docs/0b7e4c1a/runbooks" },
  { name: "guides", path: ".tack/docs/0b7e4c1a/guides" },
];

const handbook: GuidanceSkillSource = {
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

/** The description of the guidance skill of `source`. */
const descriptionOf = (source: GuidanceSkillSource) =>
  renderGuidanceSkill({ name: "team-handbook-guidance-tk", source }).description;

it("names a guidance skill after a source with guidance whose label names it alone", () => {
  const { guidance } = handbook;
  expect(guidanceSkillOf({ label: "team-handbook", guidance })).toEqual({
    name: "team-handbook-guidance-tk",
    label: "team-handbook",
    guidance,
  });
  // No guidance, no label, a label two sources share, or a name past 64 characters: no skill.
  expect(guidanceSkillOf({ label: "vendor-kit" })).toBeUndefined();
  expect(guidanceSkillOf({ guidance })).toBeUndefined();
  expect(
    guidanceSkillOf({ label: "team-handbook", labelOrigin: "clashing", guidance }),
  ).toBeUndefined();
  // The suffix takes 12 of the 64 characters: a label of 52 names a skill, one of 53 does not.
  const longest = "a".repeat(52);
  expect(guidanceSkillOf({ label: `${longest}a`, guidance })).toBeUndefined();
  expect(guidanceSkillOf({ label: longest, guidance })?.name).toBe(`${longest}-guidance-tk`);
});

it("warns about guidance that gets no guidance skill because the name it would take is too long", () => {
  const { guidance } = handbook;
  const longest = "a".repeat(52);
  expect(guidanceSkillWarnings({ name: longest, guidance })).toEqual([]);
  expect(guidanceSkillWarnings({ name: `${longest}a` })).toEqual([]);
  expect(guidanceSkillWarnings({ name: `${longest}a`, guidance })).toEqual([
    {
      code: "source-guidance-name-long",
      field: "name",
      message: `The guidance skill of this source would be named ${longest}a-guidance-tk, 65 characters, over the 64 a skill name takes, so Tack generates none and agents never see this guidance. Shorten the name.`,
    },
  ]);
});

it("describes a guidance skill by its source and each when line, within the description limit", () => {
  expect(descriptionOf(handbook)).toBe(
    "Guidance of the Tack source team-handbook, behind the skills and agents linked from it: The team handbook: deploy and review skills, and the runbooks. Load it before you edit any skill or runbook of this source; before you read or use any runbook.",
  );
  // It names docs only where the source has docs mounts.
  expect(descriptionOf({ ...handbook, docs })).toMatch(
    /^Guidance of the Tack source team-handbook, behind the skills, agents and docs linked from it: /u,
  );
  expect(descriptionOf({ ...handbook, docs: [] })).toContain("skills and agents");
  // A when line that opens with an acronym keeps its case, and a source without a description
  // leaves it out.
  expect(
    descriptionOf({
      label: "vendor-kit",
      path: "/Users/ada/lib/vendor-kit",
      maintainers: [],
      guidance: [{ when: "API changes need a review.", body: "Ask first." }],
    }),
  ).toBe(
    "Guidance of the Tack source vendor-kit, behind the skills and agents linked from it: Load it API changes need a review.",
  );
  // Past the limit, the source's description is cut first, and every when line stays.
  const long = descriptionOf({ ...handbook, description: "handbook-".repeat(130) });
  expect(long).toHaveLength(agentSkillLimits.description);
  expect(long).toMatch(
    /^Guidance of the Tack source team-handbook, behind the skills and agents linked from it: handbook-handbook-.+… Load it before you edit any skill or runbook of this source; before you read or use any runbook\.$/u,
  );
  // When lines too long on their own leave no room for the description, and lose their end.
  const whens = descriptionOf({
    ...handbook,
    guidance: [{ when: "Before-you-edit-a-file-".repeat(60), body: "Branch first." }],
  });
  expect(whens).toHaveLength(agentSkillLimits.description);
  expect(whens).not.toContain("The team handbook");
  expect(whens).toMatch(/…$/u);
  // With room for only a few characters, a description that does not fit is left out, and one
  // that fits stays whole.
  const opening =
    "Guidance of the Tack source team-handbook, behind the skills and agents linked from it:";
  const room = 5;
  const when = "x".repeat(
    agentSkillLimits.description - opening.length - "Load it .".length - 2 - room,
  );
  const crowded = { ...handbook, guidance: [{ when, body: "Branch first." }] };
  expect(descriptionOf(crowded)).toBe(`${opening} Load it ${when}.`);
  expect(descriptionOf({ ...crowded, description: "Docs." })).toBe(
    `${opening} Docs. Load it ${when}.`,
  );
  // A cut never splits a character in two, wherever it falls.
  for (const description of ["🧭".repeat(600), `x${"🧭".repeat(600)}`]) {
    const emoji = descriptionOf({ ...handbook, description });
    expect(emoji.length).toBeLessThanOrEqual(agentSkillLimits.description);
    expect(emoji).toMatch(/🧭… Load it before/u);
  }
});

it("renders a guidance skill as its source's facts and guidance, then how to reach every other source", () => {
  const { text, description, inputs } = renderGuidanceSkill({
    name: "team-handbook-guidance-tk",
    source: handbook,
  });
  const { frontmatter, body } = partsOf(text);
  expect(frontmatter).toEqual({ name: "team-handbook-guidance-tk", description });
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
      "## Other sources",
      "",
      "Every skill, agent and doc that Tack links is a link into a Tack source. Editing a file through its link changes the source, for everyone who links it. To learn about another one:",
      "",
      "- `realpath FILE` prints the real file, inside the folder of its source.",
      "- `tack source` lists every registered source by label, folder and maintainers; `tack source --json` adds each one's `description` and `guidance`.",
      "- `tack catalog --details` lists every resource with its source and the declaration that found it.",
      "- A source with guidance has its own `LABEL-guidance-tk` skill, such as this one.",
      "- The `tack-user-resources` skill, when it is linked, lists the skills and agents linked for the user, by what each does.",
      "",
      "Change a linked file in its source, never through a copy. The `manage-tack-sources` skill says how to add one.",
      "",
    ].join("\n"),
  );
});

it("names each docs mount of a source, and how to search the files behind it", () => {
  const { body } = partsOf(
    renderGuidanceSkill({ name: "team-handbook-guidance-tk", source: { ...handbook, docs } }).text,
  );
  expect(body).toContain(
    "- Docs mounts: `runbooks` at `.tack/docs/0b7e4c1a/runbooks`, `guides` at `.tack/docs/0b7e4c1a/guides`",
  );
  expect(body).toContain("List one with `find -L MOUNT -type f`");
});

it("keeps every when line and points to the tack.yaml when the bodies are too long together", () => {
  const body = "x".repeat(guidanceBodyLimit);
  const { text } = renderGuidanceSkill({
    name: "team-handbook-guidance-tk",
    source: {
      ...handbook,
      maintainers: [],
      guidance: [...handbook.guidance, { when: "Always.", body }],
    },
  });
  expect(text).toContain(
    "Its bodies are too long to show here: read each one in `guidance` of `/Users/ada/src/team-handbook/tack.yaml` when it applies.",
  );
  expect(text).toContain("**Always.**");
  expect(text).not.toContain(body);
  expect(text).toContain("- Maintainers: none listed");
});

it("records the hash of its inputs, which changes with any input", () => {
  const first = renderGuidanceSkill({ name: "team-handbook-guidance-tk", source: handbook });
  expect(renderGuidanceSkill({ name: "team-handbook-guidance-tk", source: handbook })).toEqual(
    first,
  );
  expect(first.inputs).toMatch(/^[0-9a-f]{16}$/u);
  const changed = renderGuidanceSkill({
    name: "team-handbook-guidance-tk",
    source: { ...handbook, maintainers: ["other-team"] },
  });
  expect(changed.inputs).not.toBe(first.inputs);
});

it("keeps every generated skill within the limits Tack checks on an authored skill", () => {
  // The worst case: the longest label that still names a skill, and description, when lines and
  // characters long enough to pass every limit.
  const label = "a".repeat(portableNameMaxLength - guidanceSkillSuffix.length);
  const guidance = [
    { when: `${"Before you edit a file ".repeat(80)}🧭`, body: "Branch first." },
    { when: "🧭".repeat(400), body: "Ask first." },
  ];
  const skill = guidanceSkillOf({ label, guidance });
  expect(skill).toBeDefined();
  const name = skill?.name ?? "";
  for (const description of [undefined, "🧭".repeat(2000), "d".repeat(5000)]) {
    const source = {
      ...handbook,
      label,
      guidance,
      ...(description === undefined ? {} : { description }),
    };
    const { frontmatter } = partsOf(renderGuidanceSkill({ name, source }).text);
    const decoded = Schema.decodeUnknownSync(SkillFrontmatterSchema)(frontmatter);
    expect(decoded.name).toBe(name);
  }
});
