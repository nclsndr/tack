import { expect, it } from "vitest";
import { skillNameCollisionMessage } from "../sources/catalog-schema.ts";
import { skillNameCollisions } from "./generated-skill.ts";

const guidance = [{ when: "Always.", body: "Branch first." }];

/** A source skill named `name`, of the source labelled `source`. */
const skill = (name: string, source = "team-handbook") => ({
  name,
  source,
  sourcePath: `/Users/ada/src/${source}`,
  sourceRegistrationId: "7d1c3b0e-4f5a-4c2b-9e8d-1a2b3c4d5e6f",
  path: `/Users/ada/src/${source}/skills/${name}`,
});

it("finds each skill named like a skill Tack generates, with what Tack generates it for", () => {
  const sources = [{ label: "team-handbook", guidance }, { label: "vendor-kit" }];
  expect(
    skillNameCollisions(sources, [
      skill("review"),
      skill("tack-user-resources"),
      skill("team-handbook-guidance-tk", "vendor-kit"),
      // A source without guidance gets no guidance skill, so its name stays free.
      skill("vendor-kit-guidance-tk"),
      // Only the suffix Tack appends is reserved.
      skill("team-handbook-guidance"),
    ]),
  ).toEqual([
    { ...skill("tack-user-resources"), generatedFor: "the skills and agents linked for the user" },
    {
      ...skill("team-handbook-guidance-tk", "vendor-kit"),
      generatedFor: "the guidance of the source team-handbook",
    },
  ]);
});

it.each(["tack", "tack-docs", "tack-scripts"])(
  "reserves the guidance skill of the built-in source %s with no source given",
  (label) => {
    expect(skillNameCollisions([], [skill(`${label}-guidance-tk`)])).toEqual([
      {
        ...skill(`${label}-guidance-tk`),
        generatedFor: `the guidance of the source ${label}`,
      },
    ]);
  },
);

it("words a collision with its skill, its source, the skill Tack generates and the fix", () => {
  expect(
    skillNameCollisionMessage({
      ...skill("tack-guidance-tk", "vendor-kit"),
      generatedFor: "the guidance of the source tack",
    }),
  ).toBe(
    "The skill tack-guidance-tk of the source vendor-kit has the name of the skill Tack generates for the guidance of the source tack, so Tack cannot link both. Rename that skill: its folder and the name in its SKILL.md.",
  );
});
