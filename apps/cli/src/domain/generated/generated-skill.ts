import { builtinSourceNames } from "@tackup/definitions";
import type { SkillNameCollision } from "../sources/catalog-schema.ts";
import { guidanceSkillOf, guidanceSkillSuffix, type GuidedSource } from "./guidance-skill.ts";
import { userResourcesSkillName } from "./user-resources-skill.ts";

/**
 * The registration ID of the skills Tack generates. No source has it: it marks the managed links
 * to a generated skill, whose folder is in Tack's state directory, never in a source.
 */
export const generatedSkillRegistrationId = "5c0f2a1e-7d3b-4e8a-9b6c-2f4d8e1a3c57";

/** The address of a skill Tack generates, by its name. */
export const generatedSkillAddress = (name: string) =>
  ({ kind: "skill", name, sourceRegistrationId: generatedSkillRegistrationId }) as const;

/** What Tack generates the guidance skill of the source labelled `label` for. */
const guidanceOf = (label: string) => `the guidance of the source ${label}`;

/**
 * The names Tack reserves for the skills it generates, each with what Tack generates it for: the
 * user's linked resources, the guidance of each built-in source, whether its extension is on or
 * not, and the guidance of each of `sources` that gets a guidance skill.
 */
const reservedSkillNames = (sources: ReadonlyArray<GuidedSource>): ReadonlyMap<string, string> =>
  new Map([
    [userResourcesSkillName, "the skills and agents linked for the user"],
    ...builtinSourceNames.map(
      (label) => [`${label}${guidanceSkillSuffix}`, guidanceOf(label)] as const,
    ),
    ...sources.flatMap((source) => {
      const skill = guidanceSkillOf(source);
      return skill === undefined ? [] : [[skill.name, guidanceOf(skill.label)] as const];
    }),
  ]);

/**
 * Each of `skills` whose name is one Tack reserves for a skill it generates, given `sources`: the
 * sources whose guidance skills Tack can generate. This is the one rule every command applies,
 * the catalog to the registered sources and `source add` and `source check` to the state with
 * their source in it.
 */
export const skillNameCollisions = (
  sources: ReadonlyArray<GuidedSource>,
  skills: ReadonlyArray<Omit<SkillNameCollision, "generatedFor">>,
): ReadonlyArray<SkillNameCollision> => {
  const reserved = reservedSkillNames(sources);
  return skills.flatMap((skill) => {
    const generatedFor = reserved.get(skill.name);
    return generatedFor === undefined ? [] : [{ ...skill, generatedFor }];
  });
};
