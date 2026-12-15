import { Effect } from "effect";
import {
  catalogAddressCandidates,
  listChoices,
  listProfileLayers,
  removeChoices,
  setChoices,
} from "../../features/choices/choice.ts";
import {
  checkPick,
  pickableCatalog,
  resolvePick,
  storedPickFor,
} from "../../features/choices/pick.ts";
import { refuseRevivingPicks } from "../../features/profiles/bundle-snapshot.ts";
import { withCommandWriter } from "../../features/writer/recovered-writer.ts";
import { readInvocationSnapshot } from "../../features/snapshot/command-snapshot.ts";
import type { StateOptions } from "../../services/state-store.ts";
import { resourceAddressIdentity } from "../../domain/sources/catalog-schema.ts";
import { choiceIdentity, type Namespace } from "../../domain/choices/choice-schema.ts";
import { invocation as commandInvocation, userExcludeCommand } from "../envelope/command-line.ts";
import { type HostFailure, outcomeForReferenceErrors } from "../envelope/errors.ts";
import { choiceSetOutcome } from "../envelope/outcomes.ts";
import { implement } from "./route.ts";
import { pickExclude, pickInclude, pickList, pickRemove } from "../commands/pick.ts";
import { choiceListView } from "../human/inspection-lists.ts";
import { choiceRemoveView, choiceSetView } from "../human/mutation-views.ts";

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
      const pickable = pickableCatalog(catalog, request.decision, request.namespace);
      const [choices, failures] = yield* resolveEach(request.references, (reference) =>
        resolvePick(pickable, reference).pipe(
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
      yield* refuseRevivingPicks(snapshot, choices);
      return choiceSetOutcome(
        outcome,
        yield* setChoices(writer, distinct(choices, choiceIdentity)),
        (address) => catalogAddressCandidates(pickable, address),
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
        decision: "include",
        namespace: invocation.namespace,
        references: invocation.references,
      }),
  }),
  implement(pickExclude, {
    view: choiceSetView,
    run: (invocation, { stateOptions, outcome }) =>
      setPicks(stateOptions, outcome, {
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
            storedPickFor(catalog, choices, reference, commandInvocation("pick-list")),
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
