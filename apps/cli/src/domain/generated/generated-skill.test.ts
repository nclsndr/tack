import { expect, it } from "vitest";
import type { NamedResource } from "../sources/catalog-schema.ts";
import { nameHolderOf, nameHolders, takenGeneratedNames } from "./generated-skill.ts";

const guidance = [{ when: "Always.", body: "Branch first." }];

/** A source skill named `name`, of the source labelled `source`. */
const skill = (name: string, source = "team-handbook"): NamedResource => ({
  kind: "skill",
  name,
  source,
  sourcePath: `/Users/ada/src/${source}`,
  sourceRegistrationId: "7d1c3b0e-4f5a-4c2b-9e8d-1a2b3c4d5e6f",
  path: `/Users/ada/src/${source}/skills/${name}`,
});

it("finds each skill that takes the name of a skill Tack generates, with what Tack generates it for", () => {
  const sources = [{ label: "team-handbook", guidance }, { label: "vendor-kit" }];
  expect(
    takenGeneratedNames(sources, [
      skill("review"),
      skill("tack-user-resources"),
      skill("team-handbook-guidance-tk", "vendor-kit"),
      // A source without guidance gets no guidance skill, so its name stays free.
      skill("vendor-kit-guidance-tk"),
      // Only the suffix Tack appends makes a generated name.
      skill("team-handbook-guidance"),
    ]),
  ).toEqual([
    {
      resource: skill("tack-user-resources"),
      holder: { _tag: "generated", generatedFor: "the skills and agents linked for the user" },
    },
    {
      resource: skill("team-handbook-guidance-tk", "vendor-kit"),
      holder: { _tag: "generated", generatedFor: "the guidance of the source team-handbook" },
    },
  ]);
});

it("takes the guidance skill names of the built-in sources only from the sources present", () => {
  const skills = ["tack", "tack-docs", "tack-scripts"].map((label) =>
    skill(`${label}-guidance-tk`),
  );
  expect(takenGeneratedNames([], skills)).toEqual([]);
  expect(
    takenGeneratedNames([{ label: "tack", labelOrigin: "declared", guidance }], skills),
  ).toEqual([
    {
      resource: skill("tack-guidance-tk"),
      holder: { _tag: "generated", generatedFor: "the guidance of the source tack" },
    },
  ]);
});

it("names what holds a resource name: a generated skill first, then the first resource of its kind", () => {
  const resource = (kind: "skill" | "agent", name: string, source: string): NamedResource => ({
    kind,
    name,
    source,
    sourcePath: `/Users/ada/src/${source}`,
    sourceRegistrationId: `id-${source}`,
    path: `/Users/ada/src/${source}/${name}`,
  });
  const holders = nameHolders(
    [{ label: "team-handbook", labelOrigin: "declared", guidance }],
    [
      resource("skill", "review", "tools"),
      resource("skill", "review", "kit"),
      resource("skill", "team-handbook-guidance-tk", "kit"),
    ],
  );
  const holderOf = (kind: "skill" | "agent", name: string, source: string) =>
    nameHolderOf(holders, resource(kind, name, source));
  expect(holderOf("skill", "team-handbook-guidance-tk", "vendor")).toEqual({
    _tag: "generated",
    generatedFor: "the guidance of the source team-handbook",
  });
  expect(holderOf("skill", "tack-user-resources", "vendor")).toEqual({
    _tag: "generated",
    generatedFor: "the skills and agents linked for the user",
  });
  // The first resource of a name holds it, and is not held by itself.
  expect(holderOf("skill", "review", "kit")).toEqual({
    _tag: "resource",
    resource: resource("skill", "review", "tools"),
  });
  expect(holderOf("skill", "review", "tools")).toBeUndefined();
  // Names are held per kind, and a guidance skill needs a source present.
  expect(holderOf("agent", "review", "kit")).toBeUndefined();
  expect(holderOf("skill", "tack-docs-guidance-tk", "kit")).toBeUndefined();
});
