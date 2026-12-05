import { requireMutableChoice } from "../../features/choices/builtin-choice.ts";
import { Effect } from "effect";
import {
  catalogAddressCandidates,
  listChoices,
  listProfileLayers,
  removeChoices,
  setChoices,
} from "../../features/choices/choice.ts";
import { checkPick } from "../../features/choices/pick.ts";
import { withCommandWriter } from "../../features/writer/recovered-writer.ts";
import { readInvocationSnapshot } from "../../features/snapshot/command-snapshot.ts";
import type { StateOptions } from "../../services/state-store.ts";
import {
  ResourceReferenceError,
  parsePickReference,
  resolvePickReference,
  sourceIdsOf,
} from "../../features/sources/resource-reference.ts";
import {
  isSelectableAddress,
  resourceAddressIdentity,
  type Catalog,
} from "../../domain/sources/catalog-schema.ts";
import { selectableKinds } from "../../domain/resources/kinds.ts";
import {
  choiceIdentity,
  choiceNamespaceIdentity,
  type Namespace,
  type Choice,
} from "../../domain/choices/choice-schema.ts";
import { commandLine, userExcludeCommand } from "../envelope/command-line.ts";
import { type HostFailure, outcomeForReferenceErrors } from "../envelope/errors.ts";
import { choiceSetOutcome } from "../envelope/outcomes.ts";
import { implement } from "./route.ts";
import { pickExclude, pickInclude, pickList, pickRemove } from "../commands/pick.ts";
import { choiceListView } from "../human/inspection-lists.ts";
import { choiceRemoveView, choiceSetView } from "../human/mutation-views.ts";

const resolvePick = Effect.fnUntraced(function* (catalog: Catalog, reference: string) {
  const entry = yield* resolvePickReference(catalog, reference, selectableKinds);
  if (isSelectableAddress(entry.address)) return entry.address;
  // Coverage skip: the reference resolves only pick kinds; this narrows the type for the compiler.
  /* v8 ignore next -- @preserve */
  return yield* new ResourceReferenceError({
    code: "resource-not-found",
    message: `No selectable resource matches ${reference}.`,
    candidates: [],
  });
});

/**
 * Finds the stored pick a `source:kind:name` reference names in one namespace. Its source may be a
 * label or the registration ID, so a pick whose source is no longer registered can still go.
 */
const resolveStoredPick = Effect.fnUntraced(function* (
  catalog: Catalog,
  choices: ReadonlyArray<Choice>,
  namespace: Namespace,
  reference: string,
) {
  const { source, kind, name } = yield* parsePickReference(reference, selectableKinds);
  const sourceIds = yield* sourceIdsOf(catalog, source);
  const stored = choices.find(
    (choice) =>
      choiceNamespaceIdentity(choice.namespace) === choiceNamespaceIdentity(namespace) &&
      choice.address.kind === kind &&
      choice.address.name === name &&
      sourceIds.includes(choice.address.sourceRegistrationId),
  );
  if (stored !== undefined) {
    yield* requireMutableChoice(catalog, stored.address);
    return stored.address;
  }
  // With no saved pick, a built-in reference still reports why it cannot be changed.
  const entry = yield* resolvePickReference(catalog, reference, selectableKinds).pipe(
    Effect.catchTag("ResourceReferenceError", () => Effect.succeed(undefined)),
  );
  if (entry !== undefined && isSelectableAddress(entry.address))
    yield* requireMutableChoice(catalog, entry.address);
  return yield* new ResourceReferenceError({
    code: "resource-not-found",
    message: `No stored pick matches ${reference}. Run ${commandLine("pick-list")} to list picks.`,
    candidates: [],
  });
});

/** Each item once, in the order first given, by the identity `key` gives it. */
const distinct = <A>(items: ReadonlyArray<A>, key: (item: A) => string) =>
  items.filter((item, index) => items.findIndex((other) => key(other) === key(item)) === index);

/**
 * Resolves each distinct reference, in order, and keeps going past a failure, so that every
 * failure is known before anything is written.
 */
const resolveEach = <A, E extends HostFailure, R>(
  references: ReadonlyArray<string>,
  resolve: (reference: string) => Effect.Effect<A, E, R>,
) =>
  Effect.partition(
    distinct(references, (reference) => reference),
    (reference) => resolve(reference).pipe(Effect.mapError((error) => ({ reference, error }))),
  );

/** Sets a pick for every reference, or none when one fails, from the document the writer holds. */
const setPicks = (
  stateOptions: StateOptions,
  outcome: Parameters<typeof choiceSetOutcome>[0],
  request: {
    readonly tag: "pick-include" | "pick-exclude";
    readonly decision: "include" | "exclude";
    readonly namespace: Namespace;
    readonly references: ReadonlyArray<string>;
  },
) =>
  withCommandWriter(stateOptions, (writer, snapshot) =>
    Effect.gen(function* () {
      yield* listChoices(snapshot.state, request.namespace);
      const catalog = yield* snapshot.catalog;
      const layers = yield* snapshot.profileLayers;
      const [choices, failures] = yield* resolveEach(request.references, (reference) =>
        resolvePick(catalog, reference).pipe(
          Effect.flatMap((address) =>
            checkPick(
              catalog,
              snapshot.state,
              layers,
              { address, decision: request.decision, namespace: request.namespace },
              userExcludeCommand,
            ),
          ),
        ),
      );
      const [failure, ...more] = failures;
      if (failure !== undefined) return outcomeForReferenceErrors([failure, ...more]);
      return choiceSetOutcome(
        outcome,
        yield* setChoices(writer, distinct(choices, choiceIdentity)),
        (address) => catalogAddressCandidates(catalog, address),
      );
    }),
  );

/** `tack pick include`, `exclude`, `remove` and bare `pick`: persisted choices. */
export const pickCommands = [
  implement(pickList, {
    view: choiceListView,
    run: (invocation, { stateOptions, outcome }) =>
      Effect.gen(function* () {
        const { state } = yield* readInvocationSnapshot(stateOptions);
        const choices = yield* listChoices(state, invocation.namespace);
        const profileLayers = listProfileLayers(state, invocation.namespace);
        return outcome.result({
          choices,
          ...(profileLayers.length === 0 ? {} : { profileLayers }),
        });
      }),
  }),
  implement(pickInclude, {
    view: choiceSetView,
    run: (invocation, { stateOptions, outcome }) =>
      setPicks(stateOptions, outcome, {
        tag: "pick-include",
        decision: "include",
        namespace: invocation.namespace,
        references: invocation.references,
      }),
  }),
  implement(pickExclude, {
    view: choiceSetView,
    run: (invocation, { stateOptions, outcome }) =>
      setPicks(stateOptions, outcome, {
        tag: "pick-exclude",
        decision: "exclude",
        namespace: invocation.namespace,
        references: invocation.references,
      }),
  }),
  implement(pickRemove, {
    view: choiceRemoveView,
    run: (invocation, { stateOptions, outcome }) =>
      withCommandWriter(stateOptions, (writer, snapshot) =>
        Effect.gen(function* () {
          const catalog = yield* snapshot.catalog;
          const choices = yield* listChoices(snapshot.state, invocation.namespace);
          const [addresses, failures] = yield* resolveEach(invocation.references, (reference) =>
            resolveStoredPick(catalog, choices, invocation.namespace, reference),
          );
          const [failure, ...more] = failures;
          if (failure !== undefined) return outcomeForReferenceErrors([failure, ...more]);
          const removals = distinct(addresses, resourceAddressIdentity).map((address) => ({
            address,
            namespace: invocation.namespace,
          }));
          return outcome.applied({ removals: yield* removeChoices(writer, removals) });
        }),
      ),
  }),
] as const;
