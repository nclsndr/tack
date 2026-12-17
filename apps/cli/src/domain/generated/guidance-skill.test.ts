import { Schema } from "effect";
import { expect, it } from "vitest";
import { portableNameMaxLength } from "@tackup/definitions";
import { SkillFrontmatterSchema, agentSkillLimits } from "../sources/catalog-schema.ts";
import {
  guidanceBodyLimit,
  guidanceLimitWarnings,
  guidanceWhenLimit,
  guidanceWhens,
  guidanceWhensLimit,
  sourceDescriptionLimit,
} from "../sources/source-guidance.ts";
import {
  guidanceSkillOf,
  guidanceSkillSuffix,
  guidanceShortenedWarnings,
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
  expect(guidanceSkillWarnings({ guidance }, longest)).toEqual([]);
  expect(guidanceSkillWarnings({}, `${longest}a`)).toEqual([]);
  expect(guidanceSkillWarnings({ guidance }, `${longest}a`)).toEqual([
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

/** Guidance of `count` entries whose `when` lines have `length` characters, the last one `last`. */
const whensOf = (count: number, length: number, last = length) =>
  Array.from({ length: count }, (_, index) => ({
    when: "w".repeat(index === count - 1 ? last : length),
    body: "Branch first.",
  }));

it("renders within the description limit every input the declaration's limits take, uncut", () => {
  // The longest label that names a guidance skill, skill names that fill their budget, and the
  // longest description, with 1 to 200 when lines of every length: those that fill the limit of
  // the when lines together exactly, and those just past it.
  const label = "l".repeat(portableNameMaxLength - guidanceSkillSuffix.length);
  const description = "d".repeat(sourceDescriptionLimit);
  const nameSets = [
    Array.from({ length: 40 }, (_, index) => `skill-${index}`),
    Array.from({ length: 12 }, (_, index) => `${index}`.padEnd(portableNameMaxLength, "s")),
  ];
  const separators = (count: number) => 2 * (count - 1);
  const inputs = Array.from({ length: 200 }, (_, index) => index + 1).flatMap((count) =>
    Array.from({ length: guidanceWhenLimit }, (_, index) => index + 1).flatMap((length) => {
      // The last line takes what the others leave of the limit, so the whole fills it exactly.
      const fill = guidanceWhensLimit - separators(count) - length * (count - 1);
      return [
        whensOf(count, length),
        ...(fill >= 1 && fill <= guidanceWhenLimit
          ? [whensOf(count, length, fill), whensOf(count, length, fill + 1)]
          : []),
      ];
    }),
  );
  const passing = inputs.filter(
    (guidance) => guidanceLimitWarnings({ description, guidance }).length === 0,
  );
  // Inputs at the limit pass, from one line to the most that fit, and many past it do not.
  expect(passing.some((guidance) => guidanceWhens(guidance).length === guidanceWhensLimit)).toBe(
    true,
  );
  // One-character lines and their separators fill the limit at 120 lines.
  expect(Math.max(...passing.map((guidance) => guidance.length))).toBe(120);
  expect(passing.length).toBeLessThan(inputs.length);
  for (const guidance of passing)
    for (const skills of nameSets) {
      const rendered = descriptionOf({ ...handbook, label, skills, guidance, description });
      expect(rendered.length).toBeLessThanOrEqual(agentSkillLimits.description);
      expect((namesPart(rendered) ?? "").length).toBeLessThanOrEqual(skillNamesBudget);
      // Nothing the author wrote is cut, and nothing warns that it is.
      expect(rendered).toContain(guidanceWhens(guidance));
      expect(rendered).toContain(description);
      expect(
        guidanceShortenedWarnings({ ...handbook, label, skills, guidance, description }),
      ).toEqual([]);
    }
});

it.each([
  { when: 290, description: 318 },
  { when: 290, description: 319 },
  { when: 100, description: 700 },
])(
  "keeps when lines of $when characters and a description of $description whole when the description they make fits",
  ({ when, description: length }) => {
    // Past the limits of a tack.yaml, but the source's two short skill names leave the room.
    const guidance = [{ when: "w".repeat(when), body: "Branch first." }];
    const description = "d".repeat(length);
    const source = { ...handbook, label: "lab", skills: ["alpha", "beta"], guidance, description };
    const rendered = descriptionOf(source);
    expect(rendered).toBe(
      `Tack source lab: skills alpha and beta. Load this skill before you create or edit a skill or any other file of this source, and ${"w".repeat(when)}. ${description}`,
    );
    expect(rendered.length).toBeLessThanOrEqual(agentSkillLimits.description);
    expect(guidanceShortenedWarnings(source)).toEqual([]);
  },
);

it("keeps the worst case within the description limit, shortening only what it must and saying what", () => {
  // The longest label that names a guidance skill, skill names past their budget, and a
  // description, when lines and bodies far past their limits.
  const label = "l".repeat(portableNameMaxLength - guidanceSkillSuffix.length);
  const skills = Array.from({ length: 40 }, (_, index) => `${index}`.padEnd(64, "s"));
  const description = "d".repeat(sourceDescriptionLimit * 10);
  const guidance = Array.from({ length: 30 }, (_, index) => ({
    when: `${index}`.padEnd(guidanceWhenLimit * 3, "w"),
    body: "b".repeat(guidanceBodyLimit * 3),
  }));
  const whens = guidanceWhens(guidance);
  const source = { ...handbook, label, skills, guidance, description };
  const { text, description: rendered } = renderGuidanceSkill({
    name: guidanceSkillOf({ label, guidance })?.name ?? "",
    source,
  });
  expect(rendered.length).toBeLessThanOrEqual(agentSkillLimits.description);
  // The source description goes first, then the when lines are cut at the end, with an ellipsis,
  // where the description reaches its limit.
  expect(rendered).not.toContain(description.slice(0, 20));
  expect(rendered).toHaveLength(agentSkillLimits.description);
  const keptAfter = (shortened: ReadonlyArray<{ readonly message: string }>) =>
    Number(/cuts its when lines after (\d+) characters/u.exec(shortened[0]?.message ?? "")?.[1]);
  const shortened = guidanceShortenedWarnings(source);
  const [warning] = shortened;
  const kept = keptAfter(shortened);
  expect(rendered.endsWith(`, and ${whens.slice(0, kept)}….`)).toBe(true);
  expect(warning).toEqual({
    code: "source-guidance-shortened",
    field: "guidance",
    message: `The description of the guidance skill cuts its when lines after ${kept} characters and leaves out the source description, to keep within the 1024 characters of a skill description. Shorten the when lines and the description to their limits.`,
  });
  // Every body is inlined whole.
  for (const entry of guidance) expect(text).toContain(entry.body);
  // A shorter skill name leaves the when lines its room, and the warning says where they are cut.
  const fewer = { ...source, skills: ["review"] };
  const keptWithFewer = keptAfter(guidanceShortenedWarnings(fewer));
  expect(keptWithFewer).toBeGreaterThan(kept);
  expect(descriptionOf(fewer)).toHaveLength(agentSkillLimits.description);
  expect(descriptionOf(fewer).endsWith(`, and ${whens.slice(0, keptWithFewer)}….`)).toBe(true);
});

it("leaves out only the source description when the when lines fit without it", () => {
  // With the when lines, it would take the description one character past its limit.
  const guidance = [{ when: "w".repeat(guidanceWhensLimit), body: "Ask first." }];
  const whole = descriptionOf({ ...handbook, guidance, description: "d" });
  const description = "d".repeat(agentSkillLimits.description - whole.length + 2);
  const rendered = descriptionOf({ ...handbook, guidance, description });
  expect(rendered).toContain("w".repeat(guidanceWhensLimit));
  expect(rendered).not.toContain("ddd");
  expect(descriptionOf({ ...handbook, guidance, description: description.slice(1) })).toHaveLength(
    agentSkillLimits.description,
  );
  expect(guidanceShortenedWarnings({ ...handbook, guidance, description })).toEqual([
    {
      code: "source-guidance-shortened",
      field: "description",
      message:
        "The description of the guidance skill leaves out the source description, to keep within the 1024 characters of a skill description. Shorten the when lines and the description to their limits.",
    },
  ]);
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
    { when: "w".repeat(guidanceWhenLimit - 1), body: "Ask first." },
  ];
  expect(guidanceWhens(guidance)).toHaveLength(guidanceWhensLimit);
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
