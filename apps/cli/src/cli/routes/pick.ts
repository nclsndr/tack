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
  resolveResourceReference,
  sourceQualifier,
} from "../../features/sources/resource-reference.ts";
import {
  isSelectableAddress,
  resourceAddressIdentity,
  type Catalog,
} from "../../domain/sources/catalog-schema.ts";
import { selectableKinds, type SelectableKind } from "../../domain/resources/kinds.ts";
import { choiceIdentity, type Namespace, type Choice } from "../../domain/choices/choice-schema.ts";
import { commandLine, userExcludeCommand } from "../envelope/command-line.ts";
import { argvLine } from "../../domain/hints/next-commands.ts";
import { type HostFailure, outcomeForReferenceErrors } from "../envelope/errors.ts";
import { choiceSetOutcome } from "../envelope/outcomes.ts";
import { implement } from "./route.ts";
import { pickExclude, pickInclude, pickList, pickRemove } from "../commands/pick.ts";
import { choiceListView } from "../human/inspection-lists.ts";
import { choiceRemoveView, choiceSetView } from "../human/mutation-views.ts";
import { selectorFlags, shellWord } from "@tackup/definitions";

const resolvePick = Effect.fnUntraced(function* (
  catalog: Catalog,
  reference: string,
  command: string,
  namespace: Namespace,
  kind?: SelectableKind,
) {
  const entry = yield* resolveResourceReference(
    catalog,
    reference,
    selectableKinds,
    command,
    kind,
    selectorFlags(namespace).map(shellWord),
  );
  if (isSelectableAddress(entry.address)) return entry.address;
  // Coverage skip: the reference resolves only pick kinds; this narrows the type for the compiler.
  /* v8 ignore next -- @preserve */
  return yield* new ResourceReferenceError({
    code: "resource-not-found",
    message: `No selectable resource matches ${reference}.`,
    candidates: [],
  });
});

const resolveStoredPick = Effect.fnUntraced(function* (
  catalog: Catalog,
  choices: ReadonlyArray<Choice>,
  namespace: Namespace,
  reference: string,
  kind?: SelectableKind,
) {
  const colon = reference.indexOf(":");
  const prefix = colon < 0 ? undefined : reference.slice(0, colon);
  const qualified =
    prefix !== undefined &&
    (catalog.sources?.some((source) => source.label === prefix) === true ||
      choices.some((choice) => choice.address.sourceRegistrationId === prefix));
  const name = qualified ? reference.slice(colon + 1) : reference;
  const matches = choices.filter(
    (choice) =>
      choice.namespace._tag === namespace._tag &&
      (choice.namespace._tag !== "project" ||
        namespace._tag !== "project" ||
        choice.namespace.projectName === namespace.projectName) &&
      choice.address.name === name &&
      (kind === undefined || choice.address.kind === kind) &&
      (!qualified ||
        choice.address.sourceRegistrationId === prefix ||
        sourceQualifier(catalog, choice.address.sourceRegistrationId) === prefix),
  );
  const [only] = matches;
  if (only !== undefined && matches.length === 1) {
    yield* requireMutableChoice(catalog, only.address);
    return only.address;
  }
  // With no saved pick, a built-in reference still reports why it cannot be changed.
  if (matches.length === 0) {
    const entry = yield* resolveResourceReference(
      catalog,
      reference,
      selectableKinds,
      commandLine("pick-remove"),
      kind,
    ).pipe(Effect.catchTag("ResourceReferenceError", () => Effect.succeed(undefined)));
    if (entry !== undefined && isSelectableAddress(entry.address))
      yield* requireMutableChoice(catalog, entry.address);
  }
  // The reference stays unquoted, as `resolveResourceReference` prints its candidates.
  const candidates = matches.map(
    (choice) =>
      `${commandLine("pick-remove")} ${sourceQualifier(catalog, choice.address.sourceRegistrationId)}:${choice.address.name} --kind ${choice.address.kind} ${argvLine(selectorFlags(namespace))}`,
  );
  return yield* new ResourceReferenceError({
    code: matches.length === 0 ? "resource-not-found" : "resource-ambiguous",
    message:
      matches.length === 0
        ? `No stored pick matches ${reference}. Run ${commandLine("pick-list")} to list picks.`
        : `${reference} matches several picks. Use ${candidates.join(" or ")}.`,
    candidates,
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
    readonly kind?: SelectableKind;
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
        resolvePick(
          catalog,
          reference,
          commandLine(request.tag),
          request.namespace,
          request.kind,
        ).pipe(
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
        ...(invocation.kind === undefined ? {} : { kind: invocation.kind }),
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
        ...(invocation.kind === undefined ? {} : { kind: invocation.kind }),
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
            resolveStoredPick(catalog, choices, invocation.namespace, reference, invocation.kind),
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
