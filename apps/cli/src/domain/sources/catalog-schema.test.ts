import { expect, it } from "vitest";
import { Schema } from "effect";
import {
  ResourceDependencySchema,
  resourceNameTakenMessage,
  type NamedResource,
} from "./catalog-schema.ts";

const isDependency = Schema.is(ResourceDependencySchema);

it("names a dependency's source by its label, never by registration ID", () => {
  expect(isDependency({ kind: "skill", name: "git", source: "team" })).toBe(true);
  expect(
    isDependency({ kind: "skill", name: "git", source: "00000000-0000-4000-8000-000000000001" }),
  ).toBe(false);
});

/**
 * The resource `name` of the source labelled `source`, built in or provided by a bundle when
 * `origin` says so.
 */
const named = (
  kind: NamedResource["kind"],
  name: string,
  source: string,
  origin?: "builtin" | "bundle",
): NamedResource => ({
  kind,
  name,
  source,
  sourcePath: `/Users/ada/src/${source}`,
  sourceRegistrationId: `id-${source}`,
  path: `/Users/ada/src/${source}/${kind === "skill" ? name : `${name}.md`}`,
  ...(origin === undefined ? {} : { origin }),
});

const rule =
  "Each skill or agent name is unique across Tack's sources and the skills Tack generates.";

it.each([
  [
    "a skill that takes a generated skill's name names the skill as the one to rename",
    {
      resource: named("skill", "tack-guidance-tk", "kit"),
      holder: { _tag: "generated", generatedFor: "the guidance of the source tack" },
    },
    {},
    `The skill tack-guidance-tk of the source kit at /Users/ada/src/kit/tack-guidance-tk has the name of the skill Tack generates for the guidance of the source tack. ${rule} Rename that skill: its folder and the name in its SKILL.md.`,
  ],
  [
    "a skill that takes the guidance skill name of a source being added names that source too",
    {
      resource: named("skill", "new-guidance-tk", "kit"),
      holder: { _tag: "generated", generatedFor: "the guidance of the source new" },
    },
    { renamable: "/Users/ada/src/new" },
    `The skill new-guidance-tk of the source kit at /Users/ada/src/kit/new-guidance-tk has the name of the skill Tack generates for the guidance of the source new. ${rule} Rename that skill, its folder and the name in its SKILL.md, or change \`name\` in the tack.yaml of the source at /Users/ada/src/new.`,
  ],
  [
    "two resources of sources an operator can change leave the choice to the operator",
    {
      resource: named("skill", "lint", "kit"),
      holder: { _tag: "resource", resource: named("skill", "lint", "tools") },
    },
    {},
    `The skill lint of the source kit at /Users/ada/src/kit/lint has the name of the skill lint of the source tools at /Users/ada/src/tools/lint. ${rule} Rename one of them.`,
  ],
  [
    "a built-in holder leaves only the other resource to rename",
    {
      resource: named("skill", "use-tack", "kit"),
      holder: { _tag: "resource", resource: named("skill", "use-tack", "tack", "builtin") },
    },
    {},
    `The skill use-tack of the source kit at /Users/ada/src/kit/use-tack has the name of the skill use-tack of the built-in source tack at /Users/ada/src/tack/use-tack. ${rule} Rename the skill use-tack of the source kit at /Users/ada/src/kit/use-tack: its folder and the name in its SKILL.md.`,
  ],
  [
    "a built-in resource leaves only its holder to rename, an agent by its file",
    {
      resource: named("agent", "guide", "tack-docs", "builtin"),
      holder: { _tag: "resource", resource: named("agent", "guide", "kit") },
    },
    {},
    `The agent guide of the built-in source tack-docs at /Users/ada/src/tack-docs/guide.md has the name of the agent guide of the source kit at /Users/ada/src/kit/guide.md. ${rule} Rename the agent guide of the source kit at /Users/ada/src/kit/guide.md: its file and the name in its frontmatter.`,
  ],
  [
    "a holder a bundle provided leaves only the registered resource to rename",
    {
      resource: named("skill", "lint", "kit"),
      holder: { _tag: "resource", resource: named("skill", "lint", "bundle-x1", "bundle") },
    },
    {},
    `The skill lint of the source kit at /Users/ada/src/kit/lint has the name of the skill lint of the source bundle-x1 at /Users/ada/src/bundle-x1/lint. ${rule} Rename the skill lint of the source kit at /Users/ada/src/kit/lint: its folder and the name in its SKILL.md.`,
  ],
  [
    "a resource a bundle provided leaves only its registered holder to rename",
    {
      resource: named("agent", "guide", "bundle-x1", "bundle"),
      holder: { _tag: "resource", resource: named("agent", "guide", "kit") },
    },
    {},
    `The agent guide of the source bundle-x1 at /Users/ada/src/bundle-x1/guide.md has the name of the agent guide of the source kit at /Users/ada/src/kit/guide.md. ${rule} Rename the agent guide of the source kit at /Users/ada/src/kit/guide.md: its file and the name in its frontmatter.`,
  ],
  [
    "a registered source that shares a name with a bundle can also be removed",
    {
      resource: named("agent", "guide", "kit"),
      holder: { _tag: "resource", resource: named("agent", "guide", "bundle-x1", "bundle") },
    },
    { registered: true },
    `The agent guide of the source kit at /Users/ada/src/kit/guide.md has the name of the agent guide of the source bundle-x1 at /Users/ada/src/bundle-x1/guide.md. ${rule} Rename the agent guide of the source kit (its file and the name in its frontmatter), or remove the source at /Users/ada/src/kit (registration id-kit) with \`tack source remove <registration ID>\`.`,
  ],
  [
    "a registered source that shares a name with a built-in one only renames",
    {
      resource: named("skill", "use-tack", "kit"),
      holder: { _tag: "resource", resource: named("skill", "use-tack", "tack", "builtin") },
    },
    { registered: true },
    `The skill use-tack of the source kit at /Users/ada/src/kit/use-tack has the name of the skill use-tack of the built-in source tack at /Users/ada/src/tack/use-tack. ${rule} Rename the skill use-tack of the source kit at /Users/ada/src/kit/use-tack: its folder and the name in its SKILL.md.`,
  ],
  [
    "a resource a bundle provided and a built-in holder leave the bundle to export again",
    {
      resource: named("skill", "use-tack", "bundle-x1", "bundle"),
      holder: { _tag: "resource", resource: named("skill", "use-tack", "tack", "builtin") },
    },
    {},
    `The skill use-tack of the source bundle-x1 at /Users/ada/src/bundle-x1/use-tack has the name of the skill use-tack of the built-in source tack at /Users/ada/src/tack/use-tack. ${rule} Neither can be renamed here: export the bundle again from a source that renames that skill, then apply it.`,
  ],
  [
    "a skill a bundle provided that takes a generated skill's name leaves the bundle to export again",
    {
      resource: named("skill", "tack-user-resources", "bundle-x1", "bundle"),
      holder: { _tag: "generated", generatedFor: "the skills and agents linked for the user" },
    },
    {},
    `The skill tack-user-resources of the source bundle-x1 at /Users/ada/src/bundle-x1/tack-user-resources has the name of the skill Tack generates for the skills and agents linked for the user. ${rule} Neither can be renamed here: export the bundle again from a source that renames that skill, then apply it.`,
  ],
  [
    "a skill to import is named as one, and the fix renames a holder that can change",
    {
      resource: named("skill", "lint", "kit"),
      holder: { _tag: "resource", resource: named("skill", "lint", "tools") },
    },
    { toImport: true },
    `The skill lint to import has the name of the skill lint of the source tools at /Users/ada/src/tools/lint. ${rule} Choose another skill, or rename that one first.`,
  ],
  [
    "a skill to import never asks to rename a built-in holder",
    {
      resource: named("skill", "use-tack", "kit"),
      holder: { _tag: "resource", resource: named("skill", "use-tack", "tack", "builtin") },
    },
    { toImport: true },
    `The skill use-tack to import has the name of the skill use-tack of the built-in source tack at /Users/ada/src/tack/use-tack. ${rule} Choose another skill.`,
  ],
  [
    "a skill to import never asks to rename a generated skill",
    {
      resource: named("skill", "tack-user-resources", "kit"),
      holder: { _tag: "generated", generatedFor: "the skills and agents linked for the user" },
    },
    { toImport: true },
    `The skill tack-user-resources to import has the name of the skill Tack generates for the skills and agents linked for the user. ${rule} Choose another skill.`,
  ],
] as const)("words a taken name with its holder and the fix: %s", (_case, taken, options, text) => {
  expect(resourceNameTakenMessage(taken, options)).toBe(text);
});
