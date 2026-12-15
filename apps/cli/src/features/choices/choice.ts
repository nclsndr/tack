import {
  requireDefaultSelection,
  type FixedProfileError,
} from "../../domain/profiles/profile-application.ts";
import { Effect, Match, Schema } from "effect";
import {
  NamespaceSchema,
  choiceNamespaceIdentity,
  ChoiceSchema,
  choiceIdentity,
  type Namespace,
  type Choice,
} from "../../domain/choices/choice-schema.ts";
import { ProfileLayerSchema } from "../../domain/choices/profile-layer-schema.ts";
import { NextCommandsSchema } from "../../domain/hints/next-commands.ts";
import { compareCodeUnits } from "@tackup/definitions";
import { allChoices, allProfileLayers } from "../../domain/state/state-intent.ts";
import { projectLifecycle } from "../../domain/projects/project-schema.ts";
import {
  isSelectableAddress,
  LinkableAddressSchema,
  resourceAddressIdentity,
  SelectableAddressSchema,
  type ResourceAddress,
  type SelectableAddress,
} from "../../domain/sources/catalog-schema.ts";
import type { State } from "../../domain/state/state-schema.ts";
import type { StateCheckpointWriter, StateMutation } from "../../services/state-store.ts";

/** Reports a choice operation for a project namespace that is not registered. */
export class ChoiceProjectNotFoundError extends Schema.TaggedError<ChoiceProjectNotFoundError>()(
  "ChoiceProjectNotFoundError",
  {
    code: Schema.Literal("choice-project-not-found"),
    projectName: Schema.String,
  },
) {}

/** Reports a choice mutation against a project retained only for removal cleanup. */
export class ChoiceProjectRemovingError extends Schema.TaggedError<ChoiceProjectRemovingError>()(
  "ChoiceProjectRemovingError",
  {
    code: Schema.Literal("choice-project-removing"),
    projectName: Schema.String,
  },
) {}

/**
 * Refuses a project exclude of a resource that the user namespace links: the user's link stays in
 * front of every harness in the project, so the exclude would hide nothing. `next` is the user
 * exclude that turns the resource off everywhere.
 */
export class ChoiceUserLinkedError extends Schema.TaggedError<ChoiceUserLinkedError>()(
  "ChoiceUserLinkedError",
  {
    code: Schema.Literal("project-exclude-refused"),
    address: LinkableAddressSchema,
    projectName: Schema.String,
    message: Schema.String,
    next: NextCommandsSchema,
  },
) {}

/** One choice now held and whether it changed. */
const SetChoiceResultSchema = Schema.Struct({ changed: Schema.Boolean, choice: ChoiceSchema });

/** The result of persisting or confirming one exact choice. */
export type SetChoiceResult = typeof SetChoiceResultSchema.Type;

/** The `pick include` and `pick exclude` payload: one change per resource, in the order named. */
export const ChoiceChangePayloadSchema = Schema.Struct({
  kind: Schema.Literal("choice-change"),
  changes: Schema.Array(SetChoiceResultSchema),
});

/** One choice's identity and whether it was removed. */
const RemoveChoiceResultSchema = Schema.Struct({
  address: SelectableAddressSchema,
  namespace: NamespaceSchema,
  removed: Schema.Boolean,
});

/** The result of removing or confirming the absence of one exact choice. */
export type RemoveChoiceResult = typeof RemoveChoiceResultSchema.Type;

/** The `pick remove` payload: one removal per resource, in the order named. */
export const ChoiceRemovalPayloadSchema = Schema.Struct({
  kind: Schema.Literal("choice-removal"),
  removals: Schema.Array(RemoveChoiceResultSchema),
});

/**
 * The details of a `choice-address-not-in-catalog` warning: the chosen address and the catalog
 * addresses closest to it.
 */
export const ChoiceAddressCandidatesSchema = Schema.Struct({
  candidates: Schema.Array(SelectableAddressSchema),
  subject: Schema.Struct({ address: SelectableAddressSchema }),
});

/** The details of a `choice-address-not-in-catalog` warning. */
export type ChoiceAddressCandidates = typeof ChoiceAddressCandidatesSchema.Type;

/** The exact identity needed to remove one persisted choice. */
export type RemoveChoiceOptions = {
  readonly address: SelectableAddress;
  readonly namespace: Namespace;
};

const choicesFrom = (state: State): ReadonlyArray<Choice> => allChoices(state);

/** Replaces one namespace's persisted choices in a state snapshot without persisting it. */
export const withChoice = (
  state: State,
  namespace: Namespace,
  choices: ReadonlyArray<Choice>,
): State =>
  namespace._tag === "user"
    ? {
        ...state,
        data: {
          ...state.data,
          userChoices: choices
            .filter((choice) => choice.namespace._tag === "user")
            .map(({ address, decision }) => ({ address, decision })),
        },
      }
    : {
        ...state,
        data: {
          ...state.data,
          projects: state.data.projects.map((project) =>
            project.name === namespace.projectName
              ? {
                  ...project,
                  choices: choices
                    .filter(
                      (choice) =>
                        choice.namespace._tag === "project" &&
                        choice.namespace.projectName === project.name,
                    )
                    .map(({ address, decision }) => ({ address, decision })),
                }
              : project,
          ),
        },
      };

/** Orders choices by namespace, then by address, the way state lists them. */
const sortChoices = (choices: ReadonlyArray<Choice>) =>
  [...choices].sort((left, right) => compareCodeUnits(choiceIdentity(left), choiceIdentity(right)));

/** The registered project of a name, one being removed included; fails when no project has it. */
export const requireRegisteredProject = (state: State, projectName: string) => {
  const project = state.data.projects.find((candidate) => candidate.name === projectName);
  return project === undefined
    ? Effect.fail(new ChoiceProjectNotFoundError({ code: "choice-project-not-found", projectName }))
    : Effect.succeed(project);
};

/** Fails unless the namespace is the user's or a registered project that is not being removed. */
export const requireChoiceNamespace = (state: State, namespace: Namespace) =>
  Match.value(namespace).pipe(
    Match.tag("user", () => Effect.void),
    Match.tag("project", ({ projectName }) =>
      Effect.gen(function* () {
        const project = yield* requireRegisteredProject(state, projectName);
        if (projectLifecycle(project) === "removing") {
          return yield* new ChoiceProjectRemovingError({
            code: "choice-project-removing",
            projectName,
          });
        }
        return undefined;
      }),
    ),
    Match.exhaustive,
  );

/** The failures a choice change in one namespace can end with. */
type ChoiceNamespaceError =
  | ChoiceProjectNotFoundError
  | ChoiceProjectRemovingError
  | FixedProfileError;

/** Sets one exact choice in a state document, and says whether it changed. */
const withSetChoice = (state: State, choice: Choice) =>
  Effect.gen(function* (): Effect.fn.Return<StateMutation<SetChoiceResult>, ChoiceNamespaceError> {
    yield* requireChoiceNamespace(state, choice.namespace);
    yield* requireDefaultSelection(state, choice.namespace);
    const choices = choicesFrom(state);
    const identity = choiceIdentity(choice);
    const existing = choices.find((candidate) => choiceIdentity(candidate) === identity);

    if (existing?.decision === choice.decision) {
      return { state, value: { changed: false, choice: existing } };
    }

    const nextChoices = sortChoices([
      ...choices.filter((candidate) => choiceIdentity(candidate) !== identity),
      choice,
    ]);
    return {
      state: withChoice(state, choice.namespace, nextChoices),
      value: { changed: true, choice },
    };
  });

/**
 * Applies one change per item to a state document, in order, each on the document the previous
 * one left: all of them, or none when one fails.
 */
const withEach = <Item, Result>(
  state: State,
  items: ReadonlyArray<Item>,
  change: (state: State, item: Item) => Effect.Effect<StateMutation<Result>, ChoiceNamespaceError>,
) =>
  Effect.reduce(
    items,
    (): StateMutation<ReadonlyArray<Result>> => ({ state, value: [] }),
    (applied, item) =>
      Effect.map(change(applied.state, item), (next) => ({
        state: next.state,
        value: [...applied.value, next.value],
      })),
  );

/** Persists one exact choice without consulting the live resource catalog. */
export const setChoice = Effect.fn("choices.setChoice")(function* (
  writer: StateCheckpointWriter,
  choice: Choice,
) {
  return yield* writer.checkpoint((state) => withSetChoice(state, choice));
});

/**
 * Persists several exact choices in one checkpoint, without consulting the live resource catalog:
 * all of them, or none when one fails. Each result is in the order of `choices`.
 */
export const setChoices = Effect.fn("choices.setChoices")(function* (
  writer: StateCheckpointWriter,
  choices: ReadonlyArray<Choice>,
) {
  return yield* writer.checkpoint((state) => withEach(state, choices, withSetChoice));
});

/** Levenshtein distance between two names, for did-you-mean candidates. */
const editDistance = (left: string, right: string) => {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 0; leftIndex < left.length; leftIndex += 1) {
    const current = [leftIndex + 1];
    for (let rightIndex = 0; rightIndex < right.length; rightIndex += 1) {
      current.push(
        Math.min(
          (previous[rightIndex + 1] ?? 0) + 1,
          (current[rightIndex] ?? 0) + 1,
          (previous[rightIndex] ?? 0) + (left[leftIndex] === right[rightIndex] ? 0 : 1),
        ),
      );
    }
    previous = current;
  }
  return previous[right.length] ?? 0;
};

const maximumCandidates = 5;

/**
 * Checks a chosen address against the catalog. Returns `undefined` when the catalog has it, and
 * otherwise the addresses the operator probably meant: the same name from another source or kind,
 * or the same kind with a name at most two edits away, nearest first.
 */
export const catalogAddressCandidates = (
  catalog: { readonly entries: ReadonlyArray<{ readonly address: ResourceAddress }> },
  address: SelectableAddress,
): ReadonlyArray<SelectableAddress> | undefined => {
  // Only selectable kinds (skills and agents) can be chosen, so only they are candidates.
  const addresses = catalog.entries.map((entry) => entry.address).filter(isSelectableAddress);
  const identity = resourceAddressIdentity(address);
  if (addresses.some((candidate) => resourceAddressIdentity(candidate) === identity)) {
    return undefined;
  }
  return addresses
    .map((candidate) => ({
      candidate,
      distance:
        candidate.name === address.name
          ? 0
          : candidate.kind === address.kind
            ? editDistance(candidate.name, address.name)
            : Number.POSITIVE_INFINITY,
    }))
    .filter(({ distance }) => distance <= 2)
    .sort(
      (left, right) =>
        left.distance - right.distance ||
        compareCodeUnits(
          resourceAddressIdentity(left.candidate),
          resourceAddressIdentity(right.candidate),
        ),
    )
    .slice(0, maximumCandidates)
    .map(({ candidate }) => candidate);
};

/** Removes one exact choice from a state document, and says whether one was there. */
const withoutChoice = (state: State, remove: RemoveChoiceOptions) =>
  Effect.gen(function* (): Effect.fn.Return<
    StateMutation<RemoveChoiceResult>,
    ChoiceNamespaceError
  > {
    yield* requireChoiceNamespace(state, remove.namespace);
    yield* requireDefaultSelection(state, remove.namespace);
    const identity = choiceIdentity(remove);
    const choices = choicesFrom(state);
    const retained = choices.filter((candidate) => choiceIdentity(candidate) !== identity);

    if (retained.length === choices.length) {
      return { state, value: { ...remove, removed: false } };
    }

    return {
      state: withChoice(state, remove.namespace, sortChoices(retained)),
      value: { ...remove, removed: true },
    };
  });

/** Removes one exact choice so declaration-driven behavior applies again. */
export const removeChoice = Effect.fn("choices.removeChoice")(function* (
  writer: StateCheckpointWriter,
  remove: RemoveChoiceOptions,
) {
  return yield* writer.checkpoint((state) => withoutChoice(state, remove));
});

/**
 * Removes several exact choices in one checkpoint: all of them, or none when one fails. Each
 * result is in the order of `removals`.
 */
export const removeChoices = Effect.fn("choices.removeChoices")(function* (
  writer: StateCheckpointWriter,
  removals: ReadonlyArray<RemoveChoiceOptions>,
) {
  return yield* writer.checkpoint((state) => withEach(state, removals, withoutChoice));
});

/** The `pick` payload: the persisted choices, in the order `listChoices` returns them. */
export const ChoiceListPayloadSchema = Schema.Struct({
  kind: Schema.Literal("choices"),
  choices: Schema.Array(ChoiceSchema),
  /** The profile layers enabled in the listed namespaces; absent when there are none. */
  profileLayers: Schema.optionalKey(
    Schema.Array(Schema.Struct({ namespace: NamespaceSchema, ...ProfileLayerSchema.fields })),
  ),
});

/** The profile layers of every namespace, or of one, in state order. */
export const listProfileLayers = (state: State, namespace: Namespace | undefined) =>
  allProfileLayers(state).filter(
    (layer) =>
      namespace === undefined ||
      choiceNamespaceIdentity(layer.namespace) === choiceNamespaceIdentity(namespace),
  );

/** Lists persisted choices in deterministic order, optionally narrowed to one namespace. */
export const listChoices = Effect.fn("choices.listChoices")(function* (
  state: State,
  namespace?: Namespace,
) {
  // Listing never mutates, so a project being removed still lists its retained choices.
  if (namespace?._tag === "project") yield* requireRegisteredProject(state, namespace.projectName);
  const choices = choicesFrom(state);

  return sortChoices(
    namespace === undefined
      ? choices
      : choices.filter(
          (choice) =>
            choiceNamespaceIdentity(choice.namespace) === choiceNamespaceIdentity(namespace),
        ),
  );
});
