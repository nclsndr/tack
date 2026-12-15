import { kindAndNameKey } from "../choices/choice-schema.ts";
import type { NamedResource, NameHolder, ResourceNameTaken } from "../sources/catalog-schema.ts";
import { guidanceSkillOf, type GuidedSource } from "./guidance-skill.ts";
import { userResourcesSkillName } from "./user-resources-skill.ts";

/**
 * The registration ID of the skills Tack generates. No source has it: it marks the managed links
 * to a generated skill, whose folder is in Tack's state directory, never in a source.
 */
export const generatedSkillRegistrationId = "5c0f2a1e-7d3b-4e8a-9b6c-2f4d8e1a3c57";

/** The folder of Tack's state directory that holds the skills Tack generates. */
export const generatedFolder = "generated";

/** The address of a skill Tack generates, by its name. */
export const generatedSkillAddress = (name: string) =>
  ({ kind: "skill", name, sourceRegistrationId: generatedSkillRegistrationId }) as const;

/** What Tack generates the guidance skill of the source labelled `label` for. */
const guidanceOf = (label: string) => `the guidance of the source ${label}`;

/**
 * What holds each resource name of the state, by kind: each skill Tack generates, for the user's
 * linked resources and for the guidance of each of `sources` that gets a guidance skill, the
 * built-in sources present among them included; then each of `resources`, the first of a name. A
 * name of one kind belongs to one holder across the state: `source add`, `source relocate`,
 * `import add` and `extension enable` refuse a resource whose name another holds, and every
 * command refuses a skill that takes a generated name ({@link takenGeneratedNames}).
 */
export const nameHolders = (
  sources: ReadonlyArray<GuidedSource>,
  resources: ReadonlyArray<NamedResource> = [],
): ReadonlyMap<string, NameHolder> =>
  // A later pair of a key wins, so the generated names come last and the resources reversed.
  new Map<string, NameHolder>([
    ...resources
      .toReversed()
      .map((resource) => [kindAndNameKey(resource), { _tag: "resource", resource }] as const),
    [
      kindAndNameKey({ kind: "skill", name: userResourcesSkillName }),
      { _tag: "generated", generatedFor: "the skills and agents linked for the user" },
    ] as const,
    ...sources.flatMap((source) => {
      const skill = guidanceSkillOf(source);
      return skill === undefined
        ? []
        : [
            [
              kindAndNameKey({ kind: "skill", name: skill.name }),
              { _tag: "generated", generatedFor: guidanceOf(skill.label) },
            ] as const,
          ];
    }),
  ]);

/** What holds the name of `resource` among `holders`, other than itself; undefined when it is free. */
export const nameHolderOf = (
  holders: ReadonlyMap<string, NameHolder>,
  resource: Pick<NamedResource, "kind" | "name" | "path">,
) => {
  const holder = holders.get(kindAndNameKey(resource));
  return holder?._tag === "resource" && holder.resource.path === resource.path ? undefined : holder;
};

/**
 * The skills among `skills` that take the name of a skill Tack generates, given `sources`, the
 * sources whose guidance skills Tack can generate, each with what Tack generates it for. This is
 * the one rule every command applies, the catalog to the registered sources and `source add` and
 * `source check` to the state with their source in it.
 */
export const takenGeneratedNames = (
  sources: ReadonlyArray<GuidedSource>,
  skills: ReadonlyArray<NamedResource>,
): ReadonlyArray<ResourceNameTaken> => {
  const holders = nameHolders(sources);
  return skills.flatMap((resource) => {
    const holder = nameHolderOf(holders, resource);
    return holder?._tag === "generated" ? [{ resource, holder }] : [];
  });
};
