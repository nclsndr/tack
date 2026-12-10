import { guidanceSkillOf, type GuidedSource } from "./guidance-skill.ts";
import { userResourcesSkillName } from "./user-resources-skill.ts";

/**
 * The registration ID of the skills Tack generates. No source has it: it marks the managed links
 * to a generated skill, whose folder is in Tack's state directory, never in a source.
 */
export const generatedSkillRegistrationId = "5c0f2a1e-7d3b-4e8a-9b6c-2f4d8e1a3c57";

/** The address of a skill Tack generates, by its name. */
export const generatedSkillAddress = (name: string) =>
  ({ kind: "skill", name, sourceRegistrationId: generatedSkillRegistrationId }) as const;

/**
 * The names Tack reserves for the skills it generates beside `sources`, each with what Tack
 * generates it for: the user's linked resources, and the guidance of each source that gets a
 * guidance skill.
 */
export const reservedSkillNames = (
  sources: ReadonlyArray<GuidedSource>,
): ReadonlyMap<string, string> =>
  new Map([
    [userResourcesSkillName, "the skills and agents linked for the user"],
    ...sources.flatMap((source) => {
      const skill = guidanceSkillOf(source);
      return skill === undefined
        ? []
        : [[skill.name, `the guidance of the source ${skill.label}`] as const];
    }),
  ]);
