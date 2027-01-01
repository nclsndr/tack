import { requireMutableChoice } from "../../features/choices/builtin-choice.ts";
import { refusePicksBackIntoUse, requireVisibleExcludes } from "../../features/choices/pick.ts";
import { Effect, type Context } from "effect";
import { listChoices, removeChoice, setChoice } from "../../features/choices/choice.ts";
import type { Namespace } from "../../domain/choices/choice-schema.ts";
import { attachedTo, attachmentOwner, explorerSlots } from "./attachments.ts";
import { extensionIds, extensionManifests } from "@tackup/definitions";
import type { ReconcileCommandOptions } from "../../features/reconciliation/reconcile-command.ts";
import { planSync, runSyncCommand } from "../../features/reconciliation/sync-command.ts";
import type { ReconciliationAction } from "../../domain/reconciliation/reconciliation-schema.ts";
import {
  forgetInvocationSnapshot,
  makeCommandSnapshot,
  readInvocationSnapshot,
  type CommandSnapshot,
} from "../../features/snapshot/command-snapshot.ts";
import { kindIsOn } from "../../domain/extensions/extension-need.ts";
import { catalogReport } from "../../domain/sources/catalog-report.ts";
import { profileLayersOf } from "../../domain/state/state-intent.ts";
import { withStateCheckpointWriter, type StateOptions } from "../../services/state-store.ts";
import { referencesOf } from "../human/catalog.ts";
import { withReferences, withoutColor, type Style } from "../human/style.ts";
import { padEnd, pathFrom, wrapText } from "../human/text.ts";
import type { Catalog } from "../../domain/sources/catalog-schema.ts";
import type { State } from "../../domain/state/state-schema.ts";
import { profileLayerIdentity } from "../../domain/choices/profile-layer-schema.ts";
import {
  disableProfileLayer,
  enableProfileLayer,
  requireEnableableLayer,
  requireLayerNamespace,
} from "../../features/profiles/profile-layer.ts";
import { withCommandWriter } from "../../features/writer/recovered-writer.ts";
import { explorerActivity, profileLabel, scopeKey, type DeclaredProfile } from "./activity.ts";
import type { ExplorerProfile } from "./profile-menu.ts";
import { declaredProfiles } from "./declared-profiles.ts";
import { explorerEntries, labelledAddress } from "./entries.ts";
import { pendingText, stagedState, type PendingChange } from "./edit.ts";
import { unitSummary } from "../human/plan.ts";
import { keptByText } from "../human/view.ts";
import {
  entryActionWords,
  settingsEntryCounts,
  skipReason,
  stayingReason,
} from "../human/hook-entries.ts";
import { actionResource } from "../../domain/settings-entries/planning.ts";
import { diagnosticLines, issueLines, namespaceText, plural, type Issue } from "../human/view.ts";
import { asHostFailure, outcomeForError, type HostFailure } from "../envelope/errors.ts";
import type { ExplorerState, ExplorerEntry } from "./model.ts";
import type { RouteServices } from "../envelope/route-services.ts";
import { userExcludeCommand } from "../envelope/command-line.ts";

/** The effects the session runs for edit mode, with every service already provided. */
export type ExplorerEditor = {
  /**
   * Plans the staged changes against an in-memory state. Writes nothing. Fails with the lines that
   * say why when it cannot plan them, so there is nothing to apply.
   */
  readonly preview: (
    pending: ReadonlyArray<PendingChange>,
  ) => Effect.Effect<ReadonlyArray<string>, ReadonlyArray<string>>;
  /** Persists the staged changes, applies the sync, and reloads the entries. */
  readonly apply: (pending: ReadonlyArray<PendingChange>) => Effect.Effect<{
    readonly nextState?: ExplorerState;
    readonly lines: ReadonlyArray<string>;
    /** Set when a failure or a refusal ended the apply before it was done; `lines` say why. */
    readonly stopped?: true;
    /** The reloaded entries; absent when reloading failed, so the list keeps what it had. */
    readonly entries: ReadonlyArray<ExplorerEntry> | undefined;
    /** The reloaded profiles of a user or project selection. */
    readonly profiles?: ReadonlyArray<ExplorerProfile>;
    /** The profile that fixes the reloaded selection, if one does. */
    readonly fixedBy?: string;
    /** The changes that were not saved, which stay staged; none when all were. */
    readonly unsaved?: ReadonlyArray<PendingChange>;
  }>;
};

/** A declared profile the explorer edits; its line in every state block is marked. */
type EditedProfile = {
  readonly _tag: "profile";
  readonly sourcePath: string;
  readonly profileName: string;
};

/**
 * Loads the catalog report and the explorer entries, with edit state when a user or project
 * namespace is given. `fixedBy` names the profile that fixes that namespace, if one does. A
 * profile destination only marks its own line; its editor sets the membership rows.
 */
export const loadExplorer = Effect.fnUntraced(function* (
  stateOptions: StateOptions,
  style: Style,
  destination: Namespace | EditedProfile | undefined,
) {
  const snapshot = yield* readInvocationSnapshot(stateOptions);
  const { state } = snapshot;
  const catalog = yield* snapshot.catalog;
  const reported = catalogReport(catalog, { declaredBy: true });
  // An off extension's resources get no row: nothing here could stage them.
  const report = {
    ...reported,
    resources: reported.resources.filter((resource) =>
      kindIsOn(resource.kind, state.data.enabledExtensions),
    ),
  };
  const choices = yield* listChoices(state);
  const slots = yield* explorerSlots(state);
  const layers = yield* snapshot.profileLayers;
  const declared = yield* declaredProfiles(snapshot, catalog);
  const destinations = explorerActivity(state, catalog, layers, declared, slots);
  if (destination === undefined || destination._tag === "profile")
    return {
      fixedBy: undefined,
      profiles: undefined,
      report,
      entries: explorerEntries(
        report,
        choices,
        style.path,
        undefined,
        destinations,
        destination === undefined ? undefined : scopeKey(destination),
      ),
    };
  // Listing the namespace first reports an unregistered project before the session opens.
  yield* listChoices(state, destination);
  const attachments =
    destination._tag === "project" ? attachedTo(slots, state, [], destination.projectName) : [];
  const fixedBy = destinations.find(
    (item) => scopeKey(item.scope) === scopeKey(destination),
  )?.fixedBy;
  return {
    report,
    entries: explorerEntries(
      report,
      choices,
      style.path,
      { namespace: destination, attachments },
      destinations,
    ),
    profiles: layerOptions(state, catalog, destination, declared),
    fixedBy,
  };
});

/**
 * The profiles a user or project selection can turn on or off: each declared one, and each layer it
 * holds whose profile is no longer declared, which can only be turned off.
 */
const layerOptions = (
  state: State,
  catalog: Catalog,
  namespace: Namespace,
  declared: ReadonlyArray<DeclaredProfile>,
): ReadonlyArray<ExplorerProfile> => {
  const enabled = profileLayersOf(state, namespace);
  const enabledKeys = new Set(enabled.map(profileLayerIdentity));
  const offered = declared.map(({ name, reference, sourceRegistrationId }) => ({
    layer: { sourceRegistrationId, profileName: name },
    ...(reference === undefined ? {} : { reference }),
  }));
  const offeredKeys = new Set(offered.map(({ layer }) => profileLayerIdentity(layer)));
  return [
    ...offered,
    ...enabled
      .filter((layer) => offeredKeys.has(profileLayerIdentity(layer)) === false)
      .map((layer) => ({ layer })),
  ].map((profile) => ({
    ...profile,
    label: profileLabel(catalog, profile.layer.sourceRegistrationId, profile.layer.profileName),
    enabled: enabledKeys.has(profileLayerIdentity(profile.layer)),
  }));
};

/**
 * Why the explorer could not do something, wrapped for its panes: a reason of its own as it is, and
 * findings or a failure as the command that meets them reports them, with their codes.
 */
export const failureLines = (
  failure: HostFailure | ReadonlyArray<Issue> | string,
  style: Style,
): ReadonlyArray<string> => {
  if (typeof failure === "string") return wrapText(failure, style.width);
  return "_tag" in failure
    ? diagnosticLines(outcomeForError(failure).diagnostics, withoutColor(style))
    : failure.flatMap((finding) => issueLines(finding, 0, withoutColor(style)));
};

/** Names a resource by its source label, as the details panel does. */
const labelled = (address: Parameters<typeof labelledAddress>[0], style: Style) =>
  labelledAddress(address, style.source);

const actionLine = (
  action: ReconciliationAction,
  root: string,
  style: Style,
): string | undefined => {
  if (action._tag === "directory-create")
    return `  create dir  ${pathFrom(root, action.directoryPath, style)}/`;
  if (action._tag === "link-create")
    return `  ${action.previousEvidence === undefined ? "link   " : "replace"}     ${pathFrom(root, action.destinationPath, style)}  ${labelled(action.evidence.address, style)}`;
  if (action._tag === "link-remove")
    return `  unlink      ${pathFrom(root, action.destinationPath, style)}  ${labelled(action.evidence.address, style)} (${action.reason})`;
  if (action._tag === "link-adopt")
    return `  adopt       ${pathFrom(root, action.destinationPath, style)}  ${labelled(action.evidence.address, style)} (already linked)`;
  return `  forget      ${pathFrom(root, action.destinationPath, style)}  record only`;
};

const changeLines = (pending: ReadonlyArray<PendingChange>, namespace: Namespace, style: Style) => [
  `Staged changes in ${namespaceText(namespace, "prose")}`,
  ...pending.map(
    (change) =>
      `  ${pendingText(change)}  ${
        change.kind === "layer" ? `profile ${change.label}` : labelled(change.address, style)
      }`,
  ),
];

/**
 * Builds the edit-mode effects. Previews plan against `stagedState`, so nothing is persisted until
 * `apply`, which uses the same choice, extension and reconcile operations as the matching commands.
 */
export const makeExplorerEditor = (options: {
  readonly stateOptions: StateOptions;
  readonly namespace: Namespace;
  readonly style: Style;
  readonly cwd: string;
  readonly context: Context.Context<RouteServices>;
}): ExplorerEditor => {
  const { stateOptions, namespace, context } = options;
  // Resources are named by their source label in the catalog each preview or apply reads.
  const named = (catalog: Catalog) =>
    withReferences(options.style, referencesOf(catalogReport(catalog)));
  const run = <A, E>(effect: Effect.Effect<A, E, RouteServices>) =>
    Effect.provideContext(effect, context);
  // The same selection `tack sync --project <name>` or `tack sync --user` makes.
  const syncOptions: ReconcileCommandOptions = {
    apply: false,
    cwd: options.cwd,
    selector:
      namespace._tag === "user"
        ? { _tag: "user" }
        : { _tag: "project", projectName: namespace.projectName },
  };
  const projectName = namespace._tag === "project" ? namespace.projectName : undefined;
  // The reviewed layer, not only the name it had then: another source can take that name meanwhile.
  const layerRequest = (change: Extract<PendingChange, { kind: "layer" }>) => ({
    reference: change.reference,
    namespace,
    expected: change.layer,
  });
  // The checks `tack pick` makes, run on the whole batch against the state read before it, so a
  // refused change leaves no half-saved batch. A reset only needs the resource to be mutable.
  const requireBatch = Effect.fnUntraced(function* (
    catalog: Catalog,
    snapshot: CommandSnapshot,
    pending: ReadonlyArray<PendingChange>,
  ) {
    const { state, profileLayers } = snapshot;
    for (const change of pending)
      if (change.kind === "layer")
        yield* change.enabled
          ? requireEnableableLayer(snapshot, layerRequest(change))
          : requireLayerNamespace(state, namespace);
    const changes = pending.flatMap((change) => (change.kind === "choice" ? [change] : []));
    for (const { address } of changes) yield* requireMutableChoice(catalog, address);
    const choices = changes.flatMap(({ address, decision }) =>
      decision === "unset" ? [] : [{ address, decision, namespace }],
    );
    yield* requireVisibleExcludes(
      catalog,
      state,
      yield* profileLayers,
      choices,
      userExcludeCommand,
    );
    yield* refusePicksBackIntoUse(snapshot, choices);
  });

  const preview: ExplorerEditor["preview"] = (pending) =>
    run(
      Effect.gen(function* () {
        // The session outlives its first read: another command or an editor can have changed it.
        yield* forgetInvocationSnapshot;
        const current = yield* readInvocationSnapshot(stateOptions);
        const catalog = yield* current.catalog;
        const style = named(catalog);
        yield* requireBatch(catalog, current, pending);
        // Staging changes picks, attachments and layers, never sources, so the staged snapshot shares the catalog.
        const staged = yield* makeCommandSnapshot(
          stagedState(current.state, namespace, pending, yield* explorerSlots(current.state)),
          current,
        );
        const plan = yield* planSync(stateOptions, syncOptions, staged);
        const lines = [
          ...changeLines(pending, namespace, style),
          "",
          "Nothing has been written. This is the plan tack sync would apply:",
        ];
        const prepared = plan.resources;
        for (const unit of prepared?.plan.units ?? []) {
          lines.push(
            `${unit.adapter} → ${unit.target._tag === "user" ? "user" : unit.target.projectName}: ${unitSummary(unit)}${unit.keptBy === undefined ? "" : ` · ${keptByText(unit.keptBy)}`}`,
          );
          for (const action of unit.actions) {
            const line = actionLine(action, unit.target.canonicalPath, style);
            if (line !== undefined) lines.push(line);
          }
          for (const address of unit.linkedForUser ?? [])
            lines.push(`  skip        ${labelled(address, style)} (linked for the user)`);
          for (const conflict of unit.conflicts)
            lines.push(
              `  conflict    ${
                "destinationPath" in conflict
                  ? `${pathFrom(unit.target.canonicalPath, conflict.destinationPath, style)}  `
                  : ""
              }${conflict._tag} (left untouched)`,
            );
        }
        if (prepared !== undefined && prepared.plan.units.length === 0)
          lines.push("No adapter and target to plan for (see tack adapter).");
        // A conflict already named above says what its cause code would.
        const conflictTags = new Set<string>(
          (prepared?.plan.units ?? []).flatMap((unit) => unit.conflicts.map(({ _tag }) => _tag)),
        );
        for (const cause of prepared?.causes ?? [])
          if (!conflictTags.has(cause.code)) lines.push(`  note        ${cause.code}`);
        const entryLines = plan.settingsEntries.flatMap((file) => {
          const at = pathFrom(file.target.canonicalPath, file.settingsPath, style);
          const { staying } = file;
          return [
            ...file.actions.map(
              (action) =>
                `  ${padEnd(entryActionWords[action._tag][0], 11)} ${at}  ${labelled(actionResource(action), style)}`,
            ),
            ...file.skipped.map(
              (skipped) =>
                `  skip        ${at}  ${labelled(skipped.resource, style)} (${skipReason(file.adapter, skipped)})`,
            ),
            ...(staying === undefined
              ? []
              : staying.resources.map(
                  (resource) =>
                    `  stays       ${at}  ${labelled(resource, style)} (${stayingReason(file.adapter, staying)})`,
                )),
            ...file.conflicts.map(
              (conflict) => `  conflict    ${at}  ${conflict._tag} (left untouched)`,
            ),
          ];
        });
        if (entryLines.length > 0) lines.push("", "Hook entries:", ...entryLines);
        for (const id of extensionIds) {
          const mounts = plan.mounts.filter(({ owner }) => owner === id);
          const mountLines = [
            ...mounts.flatMap(({ actions }) =>
              actions.map(
                (action) =>
                  `  ${action.action.padEnd(11)} ${pathFrom(action.evidence.root, action.evidence.destinationPath, style)}`,
              ),
            ),
            ...mounts.flatMap(({ issues }) => issues.map(({ code }) => `  note        ${code}`)),
          ];
          if (mountLines.length > 0)
            lines.push("", `${extensionManifests[id].title} mounts:`, ...mountLines);
        }
        return lines;
      }),
    ).pipe(Effect.mapError((error) => failureLines(error, options.style)));

  const apply: ExplorerEditor["apply"] = Effect.fnUntraced(function* (pending) {
    const lines: Array<string> = [];
    const unsaved = new Set(pending);
    const failure = yield* run(
      Effect.gen(function* () {
        yield* forgetInvocationSnapshot;
        const snapshot = yield* readInvocationSnapshot(stateOptions);
        const catalog = yield* snapshot.catalog;
        const style = named(catalog);
        const slots = yield* explorerSlots(snapshot.state);
        // Validate the whole batch before its first write, including forged or stale staging.
        yield* requireBatch(catalog, snapshot, pending);
        for (const change of pending) {
          if (change.kind === "choice") {
            if (change.decision === "unset")
              yield* withStateCheckpointWriter(stateOptions, (writer) =>
                removeChoice(writer, { address: change.address, namespace }),
              );
            else {
              const { decision } = change;
              yield* withStateCheckpointWriter(stateOptions, (writer) =>
                setChoice(writer, { address: change.address, decision, namespace }),
              );
            }
            lines.push(`saved   ${pendingText(change)} ${labelled(change.address, style)}`);
          } else if (change.kind === "layer") {
            const request = layerRequest(change);
            yield* withCommandWriter(stateOptions, (writer, current) =>
              change.enabled
                ? enableProfileLayer(writer, current, request)
                : disableProfileLayer(writer, current, request),
            );
            lines.push(`saved   ${pendingText(change)} profile ${change.label}`);
          } else if (change.kind === "attachment" && projectName !== undefined) {
            const { address, attached } = change;
            const reference = `${address.sourceRegistrationId}:${address.name}`;
            const owner = attachmentOwner(address.kind);
            // A row shows only while its extension is on, so exactly its slot is here.
            for (const { fill } of slots.filter((slot) => slot.owner === owner))
              yield* (
                attached
                  ? fill.attach(stateOptions, projectName, reference)
                  : fill.detach(stateOptions, projectName, reference)
              ).pipe(Effect.mapError(asHostFailure));
            lines.push(`saved   ${pendingText(change)} ${address.kind} ${address.name}`);
          }
          unsaved.delete(change);
        }
        const result = yield* runSyncCommand(stateOptions, { ...syncOptions, apply: true });
        const outcomes = (result.applied?.resources?.units ?? []).flatMap((unit) => unit.actions);
        const count = (tag: "applied" | "failed" | "skipped") =>
          outcomes.filter((outcome) => outcome._tag === tag).length;
        // Foreign destinations are never replaced; say so instead of reporting nothing to do.
        const left = (result.plan.resources?.plan.units ?? []).reduce(
          (total, { summary }) => total + summary.conflict + summary.collision + summary.blocked,
          0,
        );
        lines.push(
          outcomes.length === 0 && left === 0
            ? "skills  nothing to link or remove"
            : `skills  ${[
                ...(outcomes.length === 0
                  ? []
                  : [
                      `${count("applied")} applied, ${count("failed")} failed, ${count("skipped")} skipped`,
                    ]),
                ...(left === 0 ? [] : [`${plural(left, "conflict")} left unchanged`]),
              ].join(", ")}`,
        );
        for (const outcome of outcomes)
          if (outcome._tag === "failed")
            lines.push(
              ...issueLines(
                { code: outcome.code, message: outcome.message, severity: "error" },
                2,
                withoutColor(style),
              ),
            );
        const entryActions = result.plan.settingsEntries.reduce(
          (total, file) => total + file.actions.length,
          0,
        );
        // The actions of the files the sync wrote; a file it could not write applied none of its.
        const written = settingsEntryCounts(
          result.plan.settingsEntries,
          result.applied?.settingsEntries,
        ).pending;
        if (entryActions > 0)
          lines.push(`hooks   ${written} applied, ${entryActions - written} not applied`);
        for (const id of extensionIds) {
          const mounted = (result.applied?.mounts ?? []).flatMap((entry) =>
            entry.owner === id ? entry.actions : [],
          );
          if (mounted.length > 0)
            lines.push(
              `${id.padEnd(7)} ${mounted.filter((outcome) => outcome._tag === "applied").length} applied, ${mounted.filter((outcome) => outcome._tag !== "applied").length} not applied`,
            );
          for (const outcome of mounted)
            if (outcome._tag === "failed" || outcome._tag === "blocked")
              lines.push(`  ${outcome._tag} ${outcome.message}`);
        }
        return undefined;
      }),
    ).pipe(Effect.catch((error) => Effect.succeed(failureLines(error, options.style))));
    // A refusal before the first write saved nothing, as its message says.
    const saved = lines.length > 0;
    if (failure !== undefined)
      lines.push(
        ...(saved ? [""] : []),
        ...failure,
        ...(saved ? ["", "Changes saved before this point remain; rerun to finish."] : []),
      );
    const reloaded = yield* run(
      Effect.andThen(
        forgetInvocationSnapshot,
        loadExplorer(stateOptions, options.style, namespace),
      ),
    ).pipe(Effect.catch(() => Effect.succeed(undefined)));
    return {
      lines,
      ...(failure === undefined ? {} : { stopped: true as const }),
      entries: reloaded?.entries,
      ...(reloaded === undefined || reloaded.profiles === undefined
        ? {}
        : { profiles: reloaded.profiles }),
      ...(reloaded?.fixedBy === undefined ? {} : { fixedBy: reloaded.fixedBy }),
      ...(unsaved.size === 0 ? {} : { unsaved: [...unsaved] }),
    };
  });

  return { preview, apply };
};
