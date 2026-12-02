import { Option, Schema } from "effect";
import {
  renderSourceRegistrationPlan,
  renderSourceScaffold,
  sourceCheckLines,
} from "./source-authoring.ts";
import type { DocsResourceReference } from "../../domain/docs/docs-schema.ts";
import type { SelectableAddress } from "../../domain/sources/catalog-schema.ts";
import { ChoiceAddressCandidatesSchema } from "../../features/choices/choice.ts";
import type { DocsSettingsPayloadSchema } from "../../features/docs/docs.ts";
import { ProjectRegistrationConflictDetailsSchema } from "../../features/projects/project.ts";
import type { DeclaredPayload } from "../commands/declarations.ts";
import type { Invocation } from "../commands/index.ts";
import { commandLine, selectorFlags } from "../envelope/command-line.ts";
import type { PublicEnvelope } from "../envelope/public-outcome.ts";
import { handMadeLines } from "./hand-made.ts";
import { repeatedByRows } from "./plan.ts";
import { deliverySections } from "./sync.ts";
import { displayWidth, padEnd, wrapText } from "./text.ts";
import {
  addressText,
  diagnosticLines,
  headerLines,
  hintLines,
  namespaceText,
  plural,
  sections,
} from "./view.ts";
import type { HumanView } from "./human-view.ts";
import type { Style } from "./style.ts";

// Diagnostic details are read through the schema of the failure or warning that carries them.
const decodeCandidates = Schema.decodeUnknownOption(ChoiceAddressCandidatesSchema);
const decodeProjectConflict = Schema.decodeUnknownOption(ProjectRegistrationConflictDetailsSchema);

/** What a mutation view contributes around the shared header. */
type Parts = {
  readonly scope?: string;
  /** The single confirmation sentence, wrapped to the width. */
  readonly confirmation: string;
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
    wrapText(parts.confirmation, style.width, { keepWords: true }),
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

const addressOperands = (address: SelectableAddress, style: Style) => [
  style.reference(address),
  "--kind",
  address.kind,
];

const resourceText = (resource: DocsResourceReference, style: Style) =>
  style.reference({ ...resource, kind: "docs" });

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
const mutationView =
  <Tag extends Invocation["_tag"]>(
    build: (
      applied: DeclaredPayload<Tag, "applied">,
      style: Style,
      envelope: PublicEnvelope,
    ) => Parts,
  ): HumanView<Tag> =>
  (envelope, { applied }, style) => {
    if (envelope.status === "failure") return failureView(envelope, style);
    return Option.isSome(applied)
      ? compose(envelope, style, build(applied.value, style, envelope))
      : undefined;
  };

/** `tack state init`: the state created or already there. */
export const stateInitView = mutationView<"state-init">((applied, style) => {
  const directory = style.path(applied.stateDirectory);
  return {
    confirmation: applied.alreadyInitialized
      ? `Tack was already initialized in ${directory}; the existing state was kept.`
      : `Initialized Tack state in ${directory}.`,
    // State alone links nothing: init sets up the agents and their built-in skills.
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

/** The `choice-address-not-in-catalog` warning's candidate addresses, when it carries them. */
const warnedCandidates = (envelope: PublicEnvelope) =>
  Option.flatMap(
    Option.fromNullishOr(
      envelope.diagnostics.find((diagnostic) => diagnostic.code === "choice-address-not-in-catalog")
        ?.details,
    ),
    decodeCandidates,
  );

/** `tack pick include` and `exclude`: the choice saved and what it changes. */
export const choiceSetView = mutationView<"pick-include" | "pick-exclude">(
  ({ changed, choice }, style, envelope) => {
    const subject = addressText(choice.address, style);
    const where = namespaceText(choice.namespace, "prose");
    const flags = selectorFlags(choice.namespace);
    const warned = warnedCandidates(envelope);
    const closest = Option.flatMap(warned, ({ candidates }) => Option.fromNullishOr(candidates[0]));
    return {
      scope: namespaceText(choice.namespace, "label"),
      confirmation: changed
        ? `Set ${subject} to ${choice.decision} for ${where}.`
        : `${subject} is already set to ${choice.decision} for ${where}; nothing changed.`,
      after: Option.match(warned, {
        onNone: () => [],
        onSome: ({ candidates }) => [
          style.bold("Closest catalog addresses"),
          ...(candidates.length === 0
            ? ["  none; no catalog address is close to it"]
            : candidates.map((address) => `  ${addressText(address, style)}`)),
        ],
      }),
      hints: [
        ...Option.match(closest, {
          onNone: () => [],
          onSome: (address) => [
            commandLine(
              choice.decision === "include" ? "pick-include" : "pick-exclude",
              ...addressOperands(address, style),
              ...flags,
            ),
            commandLine("pick-remove", ...addressOperands(choice.address, style), ...flags),
          ],
        }),
        commandLine("sync", ...flags),
      ],
    };
  },
);

/** `tack pick remove`: the choice forgotten. */
export const choiceRemoveView = mutationView<"pick-remove">((applied, style) => {
  const subject = addressText(applied.address, style);
  const where = namespaceText(applied.namespace, "prose");
  return {
    scope: namespaceText(applied.namespace, "label"),
    confirmation: applied.removed
      ? `Removed the choice for ${subject} from ${where}.`
      : `No choice for ${subject} exists in ${where}; nothing changed.`,
    hints: applied.removed ? [commandLine("sync", ...selectorFlags(applied.namespace))] : [],
  };
});

/** The docs settings the three docs mutations all return, after the change. */
const docsFacts = (
  settings: typeof DocsSettingsPayloadSchema.Type,
  style: Style,
): ReadonlyArray<Fact> => [
  [
    "attached",
    settings.attachments.length === 0
      ? ["none"]
      : settings.attachments.map((resource) => resourceText(resource, style)),
  ],
  ["destination", settings.destination === undefined ? [] : [settings.destination]],
  [
    "default",
    settings.defaultWritingResource === undefined
      ? []
      : [resourceText(settings.defaultWritingResource, style)],
  ],
];

const docsReconcileHint = (projectName: string) =>
  commandLine("sync", "--no-adapters", "--project", projectName);

// The envelope returns the project's docs settings, not which resource the call named or whether
// the settings changed, so these confirmations state only what is certain after the call.
export const docsAttachView = mutationView<"docs-attach">((settings, style) => ({
  scope: settings.projectName,
  confirmation: `Docs attach saved for project ${settings.projectName}; it has ${plural(settings.attachments.length, "attached resource")}.`,
  facts: docsFacts(settings, style),
  hints: [docsReconcileHint(settings.projectName)],
}));

export const docsDetachView = mutationView<"docs-detach">((settings, style) => ({
  scope: settings.projectName,
  confirmation: `Docs detach saved for project ${settings.projectName}; ${
    settings.attachments.length === 0
      ? "no attached resources remain"
      : `${plural(settings.attachments.length, "attached resource")} remain${settings.attachments.length === 1 ? "s" : ""}`
  }.`,
  facts: docsFacts(settings, style),
  hints: [docsReconcileHint(settings.projectName)],
}));

export const docsConfigureView = mutationView<"docs-configure">((settings, style) => ({
  scope: settings.projectName,
  confirmation: `Docs settings saved for project ${settings.projectName}.`,
  facts: docsFacts(settings, style),
}));

/** `source add` plans a scaffold or a registration, then applies a registration. */
/** `tack source add`: the registration or `tack.yaml` planned or written. */
export const sourceAddView: HumanView<"source-add"> = (envelope, payloads, style, details) => {
  const plan = envelope.applied === null ? Option.getOrUndefined(payloads.plan) : undefined;
  if (plan === undefined) return sourceRegistrationView(envelope, payloads, style, details);
  return plan.kind === "source-scaffold"
    ? renderSourceScaffold(envelope, plan, style)
    : renderSourceRegistrationPlan(envelope, plan, style);
};
