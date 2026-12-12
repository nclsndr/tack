import type { NamedResource, ReservedNameUse } from "../sources/catalog-schema.ts";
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

/** What Tack generates the guidance skill of the source labelled `label` for. */
const guidanceOf = (label: string) => `the guidance of the source ${label}`;

/** What holds a resource name: a skill Tack generates, or a skill or agent of a source. */
export type NameHolder =
  | { readonly _tag: "generated"; readonly generatedFor: string }
  | { readonly _tag: "resource"; readonly resource: NamedResource };

/** Holders are kept by the kind and the name they hold. */
const nameKey = (kind: NamedResource["kind"], name: string) => JSON.stringify([kind, name]);

/**
 * What holds each resource name of the state, by kind: each skill Tack generates, for the user's
 * linked resources and for the guidance of each of `sources` that gets a guidance skill, the
 * built-in sources present among them included; then each of `resources`, the first of a name. A
 * name of one kind belongs to one holder across the state: `source add`, `import add` and
 * `extension enable` refuse a resource whose name another holds, and the generated names alone are
 * the rule every command applies ({@link reservedNameUses}).
 */
export const nameHolders = (
  sources: ReadonlyArray<GuidedSource>,
  resources: ReadonlyArray<NamedResource> = [],
): ReadonlyMap<string, NameHolder> =>
  // A later pair of a key wins, so the generated names come last and the resources reversed.
  new Map<string, NameHolder>([
    ...resources
      .toReversed()
      .map(
        (resource) =>
          [nameKey(resource.kind, resource.name), { _tag: "resource", resource }] as const,
      ),
    [
      nameKey("skill", userResourcesSkillName),
      { _tag: "generated", generatedFor: "the skills and agents linked for the user" },
    ] as const,
    ...sources.flatMap((source) => {
      const skill = guidanceSkillOf(source);
      return skill === undefined
        ? []
        : [
            [
              nameKey("skill", skill.name),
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
  const holder = holders.get(nameKey(resource.kind, resource.name));
  return holder?._tag === "resource" && holder.resource.path === resource.path ? undefined : holder;
};

/**
 * The reserved-name uses among `skills`: each whose name is one Tack reserves for a skill it
 * generates, given `sources`, the sources whose guidance skills Tack can generate. This is the one
 * rule every command applies, the catalog to the registered sources and `source add` and
 * `source check` to the state with their source in it.
 */
export const reservedNameUses = (
  sources: ReadonlyArray<GuidedSource>,
  skills: ReadonlyArray<Omit<ReservedNameUse, "generatedFor">>,
): ReadonlyArray<ReservedNameUse> => {
  const holders = nameHolders(sources);
  return skills.flatMap((skill) => {
    const holder = nameHolderOf(holders, { kind: "skill", ...skill });
    return holder?._tag === "generated" ? [{ ...skill, generatedFor: holder.generatedFor }] : [];
  });
};
