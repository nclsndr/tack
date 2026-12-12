import { Schema } from "effect";
import { expect, it } from "vitest";
import { portableNameMaxLength } from "@tackup/definitions";
import { SkillFrontmatterSchema, agentSkillLimits } from "../sources/catalog-schema.ts";
import {
  guidanceBodyLimit,
  guidanceWhenLimit,
  guidanceWhensLimit,
  sourceDescriptionLimit,
} from "../sources/source-guidance.ts";
import {
  guidanceSkillDescription,
  guidanceSkillOf,
  guidanceSkillSuffix,
  guidanceSkillWarnings,
  renderGuidanceSkill,
  skillNamesBudget,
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
  skills: ["deploy", "review"],
  agents: ["reviewer"],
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

it("describes a guidance skill by the source's skills, the edit trigger, each when line, then its description", () => {
  expect(descriptionOf(handbook)).toBe(
    "Tack source team-handbook: skills deploy and review. Load this skill before you create or edit a skill or any other file of this source, and before you edit any skill or runbook of this source; before you read or use any runbook. The team handbook: deploy and review skills, and the runbooks.",
  );
  // One skill is one name; agents and docs mounts never enter the description.
  expect(descriptionOf({ ...handbook, skills: ["deploy"], docs })).toMatch(
    /^Tack source team-handbook: skill deploy\. Load this skill before /u,
  );
  // A source without a skill names none. A when line that opens with an acronym keeps its case,
  // and a source without a description leaves it out.
  expect(
    descriptionOf({
      label: "vendor-kit",
      path: "/Users/ada/lib/vendor-kit",
      maintainers: [],
      guidance: [{ when: "API changes need a review.", body: "Ask first." }],
      skills: [],
      agents: ["reviewer"],
    }),
  ).toBe(
    "Tack source vendor-kit. Load this skill before you create or edit a skill or any other file of this source, and API changes need a review.",
  );
});

/** The names part of a description: what follows `skills ` up to the first period. */
const namesPart = (description: string) =>
  /^Tack source [^:]+: skills? ([^.]+)\./u.exec(description)?.[1];

it("names the source's skills within their budget, then how many more it holds", () => {
  // Ten names whose list is exactly the budget: each is named.
  const exact = Array.from({ length: 10 }, (_, index) =>
    String(index).repeat(index === 9 ? 27 : 28),
  );
  const whole = namesPart(descriptionOf({ ...handbook, skills: exact }));
  expect(whole).toHaveLength(skillNamesBudget);
  expect(whole).toBe(`${exact.slice(0, 9).join(", ")} and ${exact[9]}`);
  // One character more, and the last name gives way to a count.
  const over = [...exact.slice(0, 9), "9".repeat(28)];
  expect(namesPart(descriptionOf({ ...handbook, skills: over }))).toBe(
    `${exact.slice(0, 9).join(", ")} and 1 more`,
  );
  // Twelve names and the count fill the budget exactly; one character more names eleven.
  const many = (first: number) => [
    "a".repeat(first),
    ...Array.from(
      { length: 19 },
      (_, index) => `${"b".repeat(18)}${String(index).padStart(2, "0")}`,
    ),
  ];
  const twelve = namesPart(descriptionOf({ ...handbook, skills: many(47) }));
  expect(twelve).toHaveLength(skillNamesBudget);
  expect(twelve).toBe(`${many(47).slice(0, 12).join(", ")} and 8 more`);
  expect(namesPart(descriptionOf({ ...handbook, skills: many(48) }))).toBe(
    `${many(48).slice(0, 11).join(", ")} and 9 more`,
  );
});

it("keeps the worst case the declaration's limits allow within the description limit, uncut", () => {
  // The longest label that names a guidance skill, names past their budget, three when lines at
  // their limit together, and the longest description.
  const label = "l".repeat(portableNameMaxLength - guidanceSkillSuffix.length);
  const skills = Array.from({ length: 40 }, (_, index) => `skill-${index}`);
  const when = (index: number) => `${index}${"w".repeat(guidanceWhenLimit - 1)}`;
  const guidance = [0, 1, 2].map((index) => ({ when: when(index), body: "Branch first." }));
  expect(guidance.reduce((total, entry) => total + entry.when.length, 0)).toBe(guidanceWhensLimit);
  const description = "d".repeat(sourceDescriptionLimit);
  const worst = guidanceSkillDescription({ label, skills, guidance, description });
  expect(label).toHaveLength(52);
  expect((namesPart(worst) ?? "").length).toBeLessThanOrEqual(skillNamesBudget);
  expect(worst.length).toBeLessThanOrEqual(agentSkillLimits.description);
  // Nothing the author wrote is cut.
  for (const part of [...guidance.map((entry) => entry.when), description])
    expect(worst).toContain(part);
});

it("fails as a defect, never with a cut, when a description past the limits would pass the description limit", () => {
  expect(() =>
    guidanceSkillDescription({
      ...handbook,
      description: "d".repeat(agentSkillLimits.description),
    }),
  ).toThrow(
    /^The guidance skill description of team-handbook has \d+ characters, past the 1024 the declaration's limits allow\.$/u,
  );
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
      "## Skills and agents",
      "",
      "Every skill and agent of this source, in the order of its `tack.yaml`:",
      "",
      "- Skills: `deploy`, `review`",
      "- Agents: `reviewer`",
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

it("inlines every body, up to the limit of the bodies together", () => {
  const body = (letter: string) => letter.repeat(guidanceBodyLimit);
  const { text } = renderGuidanceSkill({
    name: "team-handbook-guidance-tk",
    source: {
      ...handbook,
      maintainers: [],
      guidance: [
        { when: "Always.", body: body("x") },
        { when: "Before any edit.", body: body("y") },
      ],
    },
  });
  for (const [when, letter] of [
    ["Always.", "x"],
    ["Before any edit.", "y"],
  ] as const)
    expect(text).toContain(`**${when}**\n\n> ${body(letter)}\n`);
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
  // The order of the source's skills is an input: a reorder makes the skill stale.
  const reordered = renderGuidanceSkill({
    name: "team-handbook-guidance-tk",
    source: { ...handbook, skills: ["review", "deploy"] },
  });
  expect(reordered.inputs).not.toBe(first.inputs);
  expect(reordered.description).toContain("skills review and deploy.");
});

it("lists none of a kind the source does not hold", () => {
  const { body } = partsOf(
    renderGuidanceSkill({
      name: "team-handbook-guidance-tk",
      source: { ...handbook, skills: [], agents: [] },
    }).text,
  );
  expect(body).toContain("- Skills: none\n- Agents: none\n");
});

it("keeps every generated skill within the limits Tack checks on an authored skill", () => {
  // The worst case: the longest label that still names a skill, skills of the longest name, and
  // description and when lines at their limits, in characters of two code units too.
  const label = "a".repeat(portableNameMaxLength - guidanceSkillSuffix.length);
  const guidance = [
    { when: `${"Before you edit a file ".repeat(5)}🧭`, body: "Branch first." },
    { when: "🧭".repeat(guidanceWhenLimit / 2), body: "Ask first." },
    { when: "w".repeat(guidanceWhenLimit), body: "Ask first." },
  ];
  const skill = guidanceSkillOf({ label, guidance });
  expect(skill).toBeDefined();
  const name = skill?.name ?? "";
  for (const description of [
    undefined,
    "🧭".repeat(sourceDescriptionLimit / 2),
    "d".repeat(sourceDescriptionLimit),
  ]) {
    const source = {
      ...handbook,
      label,
      guidance,
      skills: Array.from({ length: 200 }, (_, index) => String(index).padStart(64, "s")),
      ...(description === undefined ? {} : { description }),
    };
    const { frontmatter } = partsOf(renderGuidanceSkill({ name, source }).text);
    const decoded = Schema.decodeUnknownSync(SkillFrontmatterSchema)(frontmatter);
    expect(decoded.name).toBe(name);
  }
});
