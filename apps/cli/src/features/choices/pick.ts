import { Effect } from "effect";
import type { Choice, Namespace } from "../../domain/choices/choice-schema.ts";
import { generatedSkillAddress } from "../../domain/generated/generated-skill.ts";
import { guidanceSkillOf } from "../../domain/generated/guidance-skill.ts";
import { userResourcesSkillName } from "../../domain/generated/user-resources-skill.ts";
import type { Guidance } from "../../domain/sources/source-guidance.ts";
import { argvLine } from "../../domain/hints/next-commands.ts";
import type { ResolvedProfileLayer } from "../../domain/choices/profile-layer.ts";
import {
  resourceAddressIdentity,
  type Catalog,
  type ResourceAddress,
} from "../../domain/sources/catalog-schema.ts";
import type { State } from "../../domain/state/state-schema.ts";
import { userLinkedExcludes, userLinksOf } from "../reconciliation/linked-for-user.ts";
import {
  readPickReference,
  resolvePickReference,
  ResourceReferenceError,
  withNamedSources,
  type NamedSource,
} from "../sources/resource-reference.ts";
import {
  pickReferenceFor,
  type ReferenceSource,
} from "../../domain/references/resource-reference.ts";
import { requireMutableChoice } from "./builtin-choice.ts";
import { ChoiceUserLinkedError, setChoices } from "./choice.ts";
import type { CommandSnapshot } from "../snapshot/command-snapshot.ts";
import { refuseRevisionsBackIntoUse } from "../snapshot/bundle-names.ts";
import type { StateCheckpointWriter } from "../../services/state-store.ts";

/**
 * The `tack` argv that excludes a resource for the user, from its `source:kind:name` reference.
 * The CLI builds it from its command model.
 */
export type UserExcludeCommand = (reference: string) => ReadonlyArray<string>;

/**
 * Refuses the first project exclude among `choices` that would hide nothing because the user
 * namespace links its resource. Its fix is the user exclude, named by source and kind.
 */
export const requireVisibleExcludes = Effect.fnUntraced(function* (
  catalog: Catalog,
  state: State,
  layers: ReadonlyArray<ResolvedProfileLayer>,
  choices: ReadonlyArray<Choice>,
  userExclude: UserExcludeCommand,
) {
  const [refused] = userLinkedExcludes(userLinksOf(state, catalog, layers), choices);
  if (refused === undefined) return undefined;
  const { address, projectName } = refused;
  const command = userExclude(pickReferenceFor(catalog, address));
  return yield* new ChoiceUserLinkedError({
    code: "project-exclude-refused",
    address,
    projectName,
    message: `Project ${projectName} cannot hide ${address.kind} ${address.name}: the user namespace links it, so every agent harness in the project would still see it. Nothing was recorded. Run \`${argvLine(command)}\` to turn it off everywhere.`,
    next: [command],
  });
});

/**
 * Checks one pick against what the catalog and state impose, and returns it when it may be
 * recorded: the resource is not built in, and a project exclude still hides something.
 */
export const checkPick = Effect.fnUntraced(function* (
  catalog: Catalog,
  state: State,
  layers: ReadonlyArray<ResolvedProfileLayer>,
  choice: Choice,
  userExclude: UserExcludeCommand,
) {
  yield* requireMutableChoice(catalog, choice.address);
  yield* requireVisibleExcludes(catalog, state, layers, [choice], userExclude);
  return choice;
});

/**
 * Refuses, as `bundle apply` does, the includes among `choices` that put an unused bundle revision
 * back into use while another source holds one of its names. `tack pick include` meets it through
 * {@link recordPicks}; the explorer runs it on a whole batch before its first write.
 */
export const refusePicksBackIntoUse = (snapshot: CommandSnapshot, choices: ReadonlyArray<Choice>) =>
  refuseRevisionsBackIntoUse(
    snapshot,
    snapshot.state,
    choices.flatMap(({ address, decision }) => (decision === "include" ? [address] : [])),
  );

/**
 * Records picks made against `snapshot`, the document `writer` holds, in one checkpoint: all of
 * them, or none when one would put a bundle revision back into use while its names are taken.
 */
export const recordPicks = Effect.fnUntraced(function* (
  writer: StateCheckpointWriter,
  snapshot: CommandSnapshot,
  choices: ReadonlyArray<Choice>,
) {
  yield* refusePicksBackIntoUse(snapshot, choices);
  return yield* setChoices(writer, choices);
});

/** What a pick reference is read against: each resource, built-in or not, and each source. */
type PickCatalog = {
  readonly entries: ReadonlyArray<{
    readonly origin?: string;
    readonly address: Pick<ResourceAddress, "kind" | "name" | "sourceRegistrationId">;
  }>;
  readonly sources?: ReadonlyArray<
    ReferenceSource & NamedSource & { readonly guidance?: Guidance }
  >;
};

/**
 * The resources a new pick may name in one namespace: the catalog's, and for an exclude each skill
 * Tack generates there: the guidance skill of each source that gets one, as
 * `generated:skill:team-handbook-guidance-tk`, and for the user `generated:skill:tack-user-resources`.
 * Its exclude turns that skill off in the namespace, which keeps a hand-made folder of its name in
 * its place.
 */
export const pickableCatalog = <Index extends PickCatalog>(
  catalog: Index,
  decision: Choice["decision"],
  namespace: Namespace,
): Index =>
  decision === "exclude"
    ? {
        ...catalog,
        entries: [
          ...catalog.entries,
          ...(namespace._tag === "user"
            ? [{ address: generatedSkillAddress(userResourcesSkillName) }]
            : []),
          ...(catalog.sources ?? []).flatMap((source) => {
            const skill = guidanceSkillOf(source);
            return skill === undefined ? [] : [{ address: generatedSkillAddress(skill.name) }];
          }),
        ],
      }
    : catalog;

/**
 * The skill, agent or hook a `source:kind:name` reference names for a new pick: one the catalog holds.
 * Its source part is read as the views print it, unhealthy sources by their derived name included.
 */
export const resolvePick = (catalog: PickCatalog, reference: string) =>
  resolvePickReference(withNamedSources(catalog), reference);

/**
 * The stored pick among `choices`, the picks of one namespace, that a `source:kind:name` reference
 * names. Its source part is read as `tack pick` prints it, so the pick of an unhealthy source goes
 * by its derived name as well as by its registration ID. A built-in resource is refused, stored or
 * not, and any other reference that names no stored pick fails with `listPicks` as its fix.
 */
export const storedPickFor = Effect.fnUntraced(function* (
  catalog: PickCatalog,
  choices: ReadonlyArray<Choice>,
  reference: string,
  listPicks: ReadonlyArray<string>,
) {
  const stored = choices.map((choice) => choice.address);
  const address = yield* readPickReference(withNamedSources(catalog), stored, reference);
  yield* requireMutableChoice(catalog, address);
  const identity = resourceAddressIdentity(address);
  if (stored.some((candidate) => resourceAddressIdentity(candidate) === identity)) return address;
  return yield* new ResourceReferenceError({
    code: "resource-not-found",
    message: `No stored pick matches ${reference}. Run ${argvLine(listPicks)} to list picks.`,
    candidates: [],
    next: [listPicks],
  });
});
