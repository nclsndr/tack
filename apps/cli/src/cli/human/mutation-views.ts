import { Option, Schema } from "effect";
import {
  renderSourceRegistrationPlan,
  renderSourceScaffold,
  sourceCheckLines,
} from "./source-authoring.ts";
import type { Namespace } from "../../domain/choices/choice-schema.ts";
import { ChoiceAddressCandidatesSchema } from "../../features/choices/choice.ts";
import { pickReference } from "../../domain/references/resource-reference.ts";
import { ProjectRegistrationConflictDetailsSchema } from "../../features/projects/project.ts";
import type { DeclaredPayload } from "../commands/declarations.ts";
import type { Invocation } from "../commands/index.ts";
import { commandLine } from "../envelope/command-line.ts";
import type { PublicEnvelope } from "../envelope/public-outcome.ts";
import { handMadeLines } from "./hand-made.ts";
import { repeatedByRows } from "./plan.ts";
import { sharedHookFileNote } from "./hook-entries.ts";
import { deliverySections } from "./sync.ts";
import { displayWidth, padEnd, paragraph, wrapText } from "./text.ts";
import { diagnosticLines, headerLines, hintLines, namespaceText, sections } from "./view.ts";
import type { HumanView } from "./human-view.ts";
import type { Style } from "./style.ts";
import { selectorFlags } from "@tackup/definitions";

// Diagnostic details are read through the schema of the failure or warning that carries them.
const decodeCandidates = Schema.decodeUnknownOption(ChoiceAddressCandidatesSchema);
const decodeProjectConflict = Schema.decodeUnknownOption(ProjectRegistrationConflictDetailsSchema);

/** What a mutation view contributes around the shared header. */
type Parts = {
  readonly scope?: string;
  /** The confirmation sentence, or one per resource, each wrapped to the width on its own lines. */
  readonly confirmation: string | ReadonlyArray<string>;
  /** Supporting facts, one block of labelled rows. */
  readonly facts?: ReadonlyArray<Fact>;
  /** Blocks that follow the facts, before the diagnostics, such as what a command linked. */
  readonly body?: ReadonlyArray<ReadonlyArray<string>>;
  /** Blocks that belong after the diagnostics, such as the catalog candidates. */
  readonly after?: ReadonlyArray<string>;
  readonly hints?: ReadonlyArray<string>;
};

/** A labelled value, or several values listed under one label. */
type Fact = readonly [label: string, values: ReadonlyArray<string>];

/**
 * Lays facts out as aligned `label  value` rows. A fact whose rows would pass the width drops its
 * values below the label instead, wrapped, so long paths and identifiers stay whole.
 */
const factLines = (allFacts: ReadonlyArray<Fact>, style: Style): ReadonlyArray<string> => {
  const facts = allFacts.filter(([, values]) => values.length > 0);
  const labelWidth = Math.max(0, ...facts.map(([label]) => displayWidth(label)));
  return facts.flatMap(([label, values]) => {
    const inline = values.map(
      (value, index) => `  ${padEnd(index === 0 ? style.dim(label) : "", labelWidth)}  ${value}`,
    );
    return inline.every((line) => displayWidth(line) <= style.width)
      ? inline
      : [
          `  ${style.dim(label)}`,
          ...values.flatMap((value) =>
            wrapText(value, Math.max(10, style.width - 4), { keepWords: true }).map(
              (line) => `    ${line}`,
            ),
          ),
        ];
  });
};

const compose = (envelope: PublicEnvelope, style: Style, parts: Parts): string =>
  sections(
    headerLines(envelope, parts.scope, style),
    (typeof parts.confirmation === "string" ? [parts.confirmation] : parts.confirmation).flatMap(
      (sentence) => wrapText(sentence, style.width, { keepWords: true }),
    ),
    factLines(parts.facts ?? [], style),
    ...(parts.body ?? []),
    diagnosticLines(
      envelope.diagnostics.filter(
        ({ code }) => parts.body === undefined || !repeatedByRows.has(code),
      ),
      style,
    ),
    parts.after,
    hintLines(parts.hints ?? [], style),
  );

/** A hint naming what the failure's own message tells the operator to run next. */
const failureHints = (envelope: PublicEnvelope): ReadonlyArray<string> =>
  envelope.diagnostics.flatMap((diagnostic): ReadonlyArray<string> => {
    const details = Option.fromNullishOr(diagnostic.details);
    switch (diagnostic.code) {
      case "registration-not-found":
        return [commandLine("source-list")];
      case "project-not-found":
        return [commandLine("project-list")];
      case "docs-resource-unavailable":
        return [commandLine("catalog")];
      case "project-registration-conflict":
        return Option.match(Option.flatMap(details, decodeProjectConflict), {
          onNone: () => [],
          // Different roots for this repository are repaired by refresh; a different repository is not.
          onSome: (conflict) =>
            conflict.existingAnchor === conflict.observedAnchor
              ? [commandLine("project-refresh", "--project", conflict.projectName)]
              : [],
        });
      default:
        return [];
    }
  });

const unique = (hints: ReadonlyArray<string>) => [...new Set(hints)];

/** The view's own hints for a failure it knows, else the commands the failure names as its fix. */
const failureView = (envelope: PublicEnvelope, style: Style): string => {
  const own = unique(failureHints(envelope));
  return sections(
    headerLines(envelope, undefined, style),
    diagnosticLines(envelope.diagnostics, style),
    hintLines(own.length === 0 ? envelope.next : own, style),
  );
};

/**
 * Builds one mutation view: failures keep header and diagnostics; successes read the decoded
 * `applied` payload, and leave a payload of another shape to the generic view.
 */
export const mutationViewOf =
  <P>(build: (applied: P, style: Style, envelope: PublicEnvelope) => Parts) =>
  (
    envelope: PublicEnvelope,
    { applied }: { readonly applied: Option.Option<P> },
    style: Style,
  ): string | undefined => {
    if (envelope.status === "failure") return failureView(envelope, style);
    return Option.isSome(applied)
      ? compose(envelope, style, build(applied.value, style, envelope))
      : undefined;
  };

/** {@link mutationViewOf} for one invocation, its payload typed by the invocation's declaration. */
export const mutationView = <Tag extends Invocation["_tag"]>(
  build: (
    applied: DeclaredPayload<Tag, "applied">,
    style: Style,
    envelope: PublicEnvelope,
  ) => Parts,
): HumanView<Tag> => mutationViewOf(build);

/** `tack state init`: the state created or already there. */
export const stateInitView = mutationView<"state-init">((applied, style) => {
  const directory = style.path(applied.stateDirectory);
  return {
    confirmation: applied.alreadyInitialized
      ? `Tack was already initialized in ${directory}; the existing state was kept.`
      : `Initialized Tack state in ${directory}.`,
    // State alone links nothing: init sets up the adapters and their built-in skills.
    hints: [commandLine("init")],
  };
});

const sourceRegistrationView = mutationView<"source-add">((applied, style, envelope) => {
  // The name a reference types, beside the path; the ID row already shows a source without a label.
  const folder = style.path(applied.registration.canonicalPath);
  const source = applied.name === applied.registration.id ? folder : `${applied.name} (${folder})`;
  return {
    confirmation:
      applied.scaffolded !== undefined
        ? `Created ${style.path(applied.scaffolded)}. Registered source ${source}.`
        : applied.alreadyRegistered
          ? `Source ${source} is already registered; nothing changed.`
          : `Registered source ${source}.`,
    facts: [
      ["id", [applied.registration.id]],
      ["docs", applied.docs.map((docs) => docs.name)],
    ],
    body: deliverySections(applied.delivery, applied.delivered, style),
    // The route names what comes next: the check of a source with problems, a project to register.
    hints: envelope.next,
    ...(applied.inspection === undefined
      ? {}
      : { after: sourceCheckLines(applied.inspection, style) }),
  };
});

/** `tack source relocate`: the new folder of the source. */
export const sourceRelocateView = mutationView<"source-relocate">((applied, style) => {
  const path = style.path(applied.registration.canonicalPath);
  const id = applied.registration.id;
  return {
    confirmation: applied.relocated
      ? `Relocated source ${id} to ${path}.`
      : `Source ${id} already points at ${path}; nothing changed.`,
    // The links into the old folder, and a guidance skill under an old label, stay until a sync.
    ...(applied.relocated ? { hints: [commandLine("sync", "--all")] } : {}),
  };
});

/** The project a `project add` names, its anchor and its roots. */
const projectFacts = (
  project: { readonly gitCommonDirectory: string; readonly roots: ReadonlyArray<string> },
  style: Style,
): ReadonlyArray<Fact> => [
  ["anchor", [style.path(project.gitCommonDirectory)]],
  ["roots", project.roots.map((root) => style.path(root))],
];

/**
 * `tack project add`: the project it would register or registered, with its anchor and roots, the
 * links its sync plans or made, and the hand-made entries in its roots. A preview names its
 * `--apply`; an application names the catalog to pick from.
 */
export const projectAddView: HumanView<"project-add"> = (envelope, payloads, style) => {
  if (envelope.status === "failure") return failureView(envelope, style);
  const applied = Option.getOrUndefined(payloads.applied);
  if (applied !== undefined)
    return compose(envelope, style, {
      scope: applied.project.name,
      confirmation: applied.alreadyRegistered
        ? `Project ${applied.project.name} is already registered.`
        : `Registered project ${applied.project.name}.`,
      facts: projectFacts(applied.project, style),
      body: deliverySections(applied.delivery, applied.delivered, style, "project"),
      after: handMadeLines(applied.handMade, style),
      hints: [commandLine("catalog")],
    });
  return Option.match(payloads.plan, {
    onNone: () => undefined,
    onSome: (plan) =>
      compose(envelope, style, {
        scope: plan.project.name,
        confirmation: `${
          plan.alreadyRegistered
            ? `Project ${plan.project.name} is already registered.`
            : `Would register project ${plan.project.name}.`
        } No files or state changed.`,
        facts: projectFacts(plan.project, style),
        body: deliverySections(plan.delivery, undefined, style, "project"),
        after: handMadeLines(plan.handMade, style),
        hints: envelope.next,
      }),
  });
};

/**
 * What a `project rename` shows of the project: the roots it keeps and the folders that move, or
 * moved once `applied`.
 */
const renameFacts = (
  renaming: {
    readonly project: { readonly roots: ReadonlyArray<string> };
    readonly movedFolders: ReadonlyArray<{ readonly to: string }>;
  },
  style: Style,
  applied: boolean,
): ReadonlyArray<Fact> => [
  ["roots", renaming.project.roots.map((root) => style.path(root))],
  [applied ? "moved" : "moves", renaming.movedFolders.map((folder) => style.path(folder.to))],
];

/**
 * `tack project hooks enable` and `disable`: whether syncs now write the project's hooks into
 * the shared hook file of each root, which the team may commit, and the sync that previews it.
 */
export const projectHooksChangeView = mutationView<
  "project-hooks-enable" | "project-hooks-disable"
>((change, style) => {
  const project = `project ${change.projectName}`;
  const file = change.files[0] === undefined ? "its shared hook file" : style.path(change.files[0]);
  const where = change.files.length > 1 ? `${file} and the same file in each other root` : file;
  return {
    scope: project,
    confirmation: change.enabled
      ? change.changed
        ? `Each sync of ${project} now writes its hooks for ${change.adapter} into ${where}.`
        : `The ${change.adapter} hooks of ${project} are already on; nothing changed.`
      : change.changed
        ? `Syncs of ${project} no longer write its hooks for ${change.adapter} into ${where}${change.adapterEnabled ? "; the next sync takes out any entries Tack wrote there" : ""}.`
        : `The ${change.adapter} hooks of ${project} are already off; nothing changed.`,
    body: [
      ...(change.enabled
        ? [
            paragraph(`${sharedHookFileNote} Tack writes only its own handlers there.`, {
              width: style.width,
              paint: style.yellow,
            }),
          ]
        : []),
      ...(change.adapterEnabled
        ? []
        : [
            paragraph(
              change.enabled
                ? `${change.adapter} is not enabled, so no sync writes the file until you enable it.`
                : `${change.adapter} is not enabled, so any entries Tack wrote there stay until you enable it and sync.`,
              { width: style.width },
            ),
          ]),
    ],
    hints: [
      // Turning hooks off that were off already may have left no entry, so it suggests no adapter.
      ...(change.adapterEnabled || (change.enabled === false && change.changed === false)
        ? []
        : [commandLine("adapter-enable", change.adapter)]),
      ...(change.changed ? [commandLine("sync", "--project", change.projectName)] : []),
    ],
  };
});

/**
 * `tack project rename`: the project's new name, the roots it keeps, the extension folders that
 * move with it and the sync of the project under its new name. A preview names its `--apply`; an
 * application names the status of the project, whose selectors take the new name from now on.
 */
export const projectRenameView: HumanView<"project-rename"> = (envelope, payloads, style) => {
  if (envelope.status === "failure") return failureView(envelope, style);
  const applied = Option.getOrUndefined(payloads.applied);
  if (applied !== undefined) {
    const name = applied.project.name;
    return compose(envelope, style, {
      scope: `project ${name}`,
      confirmation: applied.renamed
        ? `Renamed project ${applied.previousName} to ${name}; its picks, settings and links stay.`
        : `Project ${name} already has that name.`,
      facts: renameFacts(applied, style, true),
      body: deliverySections(applied.delivery, applied.delivered, style, "project"),
      hints: [commandLine("status", "--project", name)],
    });
  }
  return Option.match(payloads.plan, {
    onNone: () => undefined,
    onSome: (plan) =>
      compose(envelope, style, {
        scope: `project ${plan.project.name}`,
        confirmation: `${
          plan.renamed
            ? `Would rename project ${plan.previousName} to ${plan.project.name}; its picks, settings and links stay.`
            : `Project ${plan.project.name} already has that name.`
        } No files or state changed.`,
        facts: renameFacts(plan, style, false),
        body: deliverySections(plan.delivery, undefined, style, "project"),
        hints: envelope.next,
      }),
  });
};

/** Each `choice-address-not-in-catalog` warning's address and candidate addresses, in order. */
const warnedCandidates = (envelope: PublicEnvelope) =>
  envelope.diagnostics
    .filter((diagnostic) => diagnostic.code === "choice-address-not-in-catalog")
    .flatMap((diagnostic) => Option.toArray(decodeCandidates(diagnostic.details)));

/**
 * The view's scope and selector flags, from the namespace every resource of one run shares; none
 * when the payload names no resource.
 */
const namespaceParts = (namespace: Namespace | undefined) =>
  namespace === undefined
    ? { flags: [] }
    : { scope: namespaceText(namespace, "label"), flags: selectorFlags(namespace) };

/** `tack pick include` and `exclude`: the choices saved, one line per resource. */
export const choiceSetView = mutationView<"pick-include" | "pick-exclude">(
  ({ changes }, style, envelope) => {
    const { flags, ...scope } = namespaceParts(changes[0]?.choice.namespace);
    // Every change of one run has the decision of its command.
    const again = changes[0]?.choice.decision === "exclude" ? "pick-exclude" : "pick-include";
    const warned = warnedCandidates(envelope);
    return {
      ...scope,
      confirmation: changes.map(({ changed, choice }) => {
        const subject = pickReference(style.source, choice.address);
        const where = namespaceText(choice.namespace, "prose");
        return changed
          ? `Set ${subject} to ${choice.decision} for ${where}.`
          : `${subject} is already set to ${choice.decision} for ${where}; nothing changed.`;
      }),
      after: warned.flatMap(({ candidates, subject }) => [
        style.bold(
          warned.length === 1
            ? "Closest catalog addresses"
            : `Closest catalog addresses to ${pickReference(style.source, subject.address)}`,
        ),
        ...(candidates.length === 0
          ? ["  none; no catalog address is close to it"]
          : candidates.map((address) => `  ${pickReference(style.source, address)}`)),
      ]),
      hints: unique([
        ...warned.flatMap(({ candidates: [closest], subject: { address } }) =>
          closest === undefined
            ? []
            : [
                commandLine(again, pickReference(style.source, closest), ...flags),
                commandLine("pick-remove", pickReference(style.source, address), ...flags),
              ],
        ),
        commandLine("sync", ...flags),
      ]),
    };
  },
);

/** `tack pick remove`: the choices forgotten, one line per resource. */
export const choiceRemoveView = mutationView<"pick-remove">(({ removals }, style) => {
  const { flags, ...scope } = namespaceParts(removals[0]?.namespace);
  return {
    ...scope,
    confirmation: removals.map(({ address, namespace, removed }) => {
      const subject = pickReference(style.source, address);
      const where = namespaceText(namespace, "prose");
      return removed
        ? `Removed the choice for ${subject} from ${where}.`
        : `No choice for ${subject} exists in ${where}; nothing changed.`;
    }),
    hints: removals.some(({ removed }) => removed) ? [commandLine("sync", ...flags)] : [],
  };
});

/** The docs settings the three docs mutations all return, after the change. */
/** `source add` plans a scaffold or a registration, then applies a registration. */
/** `tack source add`: the registration or `tack.yaml` planned or written. */
export const sourceAddView: HumanView<"source-add"> = (envelope, payloads, style, details) => {
  const plan = envelope.applied === null ? Option.getOrUndefined(payloads.plan) : undefined;
  if (plan === undefined) return sourceRegistrationView(envelope, payloads, style, details);
  return plan.kind === "source-scaffold"
    ? renderSourceScaffold(envelope, plan, style)
    : renderSourceRegistrationPlan(envelope, plan, style);
};
