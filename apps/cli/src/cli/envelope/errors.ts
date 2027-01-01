import type { HostError } from "@tackup/definitions";
import { andList } from "../../domain/word-lists.ts";
import type { ExtensionFailure } from "@tackup/definitions";
import { BundleError } from "../../domain/bundles/bundle-error.ts";
import type { FixedProfileError } from "../../domain/profiles/profile-application.ts";
import { Predicate, Schema } from "effect";
import { isPlainObject, posixPath } from "../../domain/identity/portable.ts";
import { stateFormat } from "../../domain/state/state-format.ts";
import type { InvocationError } from "../commands/index.ts";
import type {
  ChoiceProjectNotFoundError,
  ChoiceProjectRemovingError,
  ChoiceUserLinkedError,
} from "../../features/choices/choice.ts";
import type { ExtensionError } from "../../features/extensions/extensions.ts";
import type { ProfileLayerError } from "../../features/profiles/profile-layer.ts";
import type { ProjectHooksError } from "../../features/choices/project-hooks.ts";
import type { ResourceReferenceError } from "../../features/sources/resource-reference.ts";
import type { AdapterDisablementValidationError } from "../../features/removal/adapter-disablement.ts";
import type {
  ProjectNotFoundError,
  ProjectRegistrationConflictError,
  ProjectRootOwnershipError,
  TargetSelectionError,
} from "../../features/projects/project.ts";
import type {
  ProjectStorageError,
  ProjectValidationError,
} from "../../features/projects/project-observation.ts";
import type { ProjectRefreshEvidenceError } from "../../features/refresh/project-refresh.ts";
import type {
  ProjectFolderTakenError,
  ProjectNameTakenError,
} from "../../features/registration/project-rename.ts";
import type {
  AdapterNotEnabledError,
  AdapterDisablementRequiredError,
} from "../../features/reconciliation/adapter.ts";
import type {
  RemovalProjectNotFoundError,
  RemovalRootNotFoundError,
} from "../../domain/reconciliation/removal-schema.ts";
import type {
  BuiltInCopyError,
  SourceNameTakenError,
  SourcePathConflictError,
  SourceRegistrationNotFoundError,
  SourceStorageError,
  SourceValidationError,
} from "../../features/sources/source.ts";
import { readerCacheRemoval } from "../../features/removal/reader-caches.ts";
import type { SourceRemovalError } from "../../features/removal/source-removal.ts";
import type { SourceReferenceError } from "../../features/sources/source-reference.ts";
import type { SourceAddRequestError } from "../../features/sources/source-scaffold.ts";
import type { ResourceNameTakenError } from "../../features/sources/catalog.ts";
import type { ImportError } from "../../features/imports/import-error.ts";
import type { ImportFetchError } from "../../services/import-remote.ts";
import type { GitCommandError, GitOutputParseError } from "../../services/git.ts";
import type {
  StateBusyError,
  StateConfigurationError,
  StateCorruptError,
  StateFormatUnsupportedError,
  StateMutationError,
  StateNotInitializedError,
  StateStorageError,
} from "../../services/state-store.ts";
import type { NextCommands } from "../../domain/hints/next-commands.ts";
import { invocation } from "./command-line.ts";
import { argvLine } from "../../domain/hints/next-commands.ts";
import { oneLine } from "./one-line.ts";
import { nameTakenReport } from "./source-errors.ts";
import type { PublicOutcome } from "./public-outcome.ts";

/** Reports host configuration that cannot be resolved before command dispatch. */
export class HostConfigurationError extends Schema.TaggedError<HostConfigurationError>()(
  "HostConfigurationError",
  {
    code: Schema.Literals(["home-directory-unavailable", "state-directory-environment-invalid"]),
    message: Schema.String,
  },
) {}

/** Marks Ctrl+C after the session has restored the terminal. */
export class ExplorerInterruptedError extends Schema.TaggedError<ExplorerInterruptedError>()(
  "ExplorerInterruptedError",
  {
    code: Schema.Literal("interrupted"),
    message: Schema.String,
  },
) {}

/** Every typed failure a command route can end with. */
export type HostFailure =
  | BuiltInCopyError
  | BundleError
  | FixedProfileError
  | AdapterDisablementValidationError
  | AdapterNotEnabledError
  | AdapterDisablementRequiredError
  | ChoiceProjectNotFoundError
  | ChoiceProjectRemovingError
  | ChoiceUserLinkedError
  | ExtensionError
  | ExtensionFailure
  | ExplorerInterruptedError
  | GitCommandError
  | GitOutputParseError
  | HostConfigurationError
  | ImportError
  | ImportFetchError
  | InvocationError
  | ProfileLayerError
  | ProjectHooksError
  | ProjectNotFoundError
  | ProjectRefreshEvidenceError
  | ProjectRegistrationConflictError
  | ProjectFolderTakenError
  | ProjectNameTakenError
  | ProjectRootOwnershipError
  | ProjectStorageError
  | ProjectValidationError
  | ResourceReferenceError
  | RemovalProjectNotFoundError
  | RemovalRootNotFoundError
  | ResourceNameTakenError
  | SourceAddRequestError
  | SourceNameTakenError
  | SourcePathConflictError
  | SourceRegistrationNotFoundError
  | SourceReferenceError
  | SourceRemovalError
  | SourceStorageError
  | SourceValidationError
  | StateBusyError
  | StateConfigurationError
  | StateCorruptError
  | StateFormatUnsupportedError
  | StateMutationError
  | StateNotInitializedError
  | StateStorageError
  | TargetSelectionError;

type Classification = PublicOutcome["classification"];
type Details = { readonly [key: string]: Schema.Json };

/**
 * How one error tag becomes a public diagnostic. `code` defaults to the error's own `code` field
 * and `message` to its own message. `details` defaults to the error's JSON-safe schema fields minus
 * `_tag` and `code`. `next` lists the commands the message names as the fix, as data, so the
 * envelope's `next` never reads them back out of the message.
 */
type ErrorRule<E> = {
  readonly classification: Classification | ((error: E) => Classification);
  readonly code?: string;
  readonly message?: string | ((error: E) => string);
  readonly details?: (error: E) => Details;
  /** The next commands; `rerun` is the command that failed, for one that can work the next time. */
  readonly next?: (error: E, rerun: NextCommands[number]) => NextCommands;
  /**
   * Several diagnostics in place of the one the other fields word, for a failure about several
   * subjects, such as one error per skill named like a generated one.
   */
  readonly diagnostics?: (error: E) => PublicOutcome["diagnostics"];
};

type ErrorRegistry = {
  readonly [K in HostFailure["_tag"]]: ErrorRule<Extract<HostFailure, { readonly _tag: K }>>;
};

const isJson = Schema.is(Schema.Json);

/** Copies the error's own schema fields that are JSON values, skipping identity and code. */
const safeFields = (error: object, omit: ReadonlyArray<string> = []): Details =>
  Object.fromEntries(
    Object.entries(error).filter(
      ([key, value]) =>
        key !== "_tag" &&
        key !== "code" &&
        !omit.includes(key) &&
        value !== undefined &&
        isJson(value),
    ),
  );

const listProjects = invocation("project-list");

/** The message for a project name that no registration has. */
const notRegistered = (projectName: string) =>
  `Project "${projectName}" is not registered. Run \`${argvLine(listProjects)}\` to list registered projects and roots.`;

const storageFailureMessage = "Tack could not safely access persisted data.";

/**
 * A target that names no registered project, project root or containing root is a configuration
 * failure in every command, as script run resolution already reports it (`run_project_not_registered`,
 * `run_cwd_not_registered`): the operator must change the selector or the registration.
 */
const unresolvedTarget: Classification = "invalid-configuration";

const projectNotFound = {
  classification: unresolvedTarget,
  code: "project-not-found",
  message: (error: { readonly projectName: string }) => notRegistered(error.projectName),
  next: () => [listProjects],
} as const;

/** The fix a re-registration with other roots names: refresh the project in place. */
const refreshRegistration = (projectName: string) =>
  invocation("project-refresh", "--project", projectName, "--apply");

const enableAdapters = (adapters: ReadonlyArray<string>) =>
  invocation("adapter-enable", ...adapters);

/** Names the adapters a sync was asked to narrow to but that are not enabled, and the fix. */
const adapterNotEnabledMessage = (adapters: ReadonlyArray<string>) => {
  const one = adapters.length === 1;
  return `${one ? "Adapter" : "Adapters"} ${andList(adapters)} ${one ? "is" : "are"} not enabled, so sync does not link for ${one ? "it" : "them"}. Run \`${argvLine(enableAdapters(adapters))}\` to preview enabling ${one ? "it" : "them"} and linking ${one ? "it" : "them"} on every target.`;
};

const listSources = invocation("source-list");
const previewSync = invocation("sync");
const update = invocation("upgrade");

/** The command that initializes the exact state directory a missing state file belongs to. */
const setUpMachine = ["tack", "init"];

const initializeState = (statePath: string) => [
  "tack",
  "--state-dir",
  posixPath.dirname(statePath),
  "state",
  "init",
];

/** The one mapping from a typed failure to its public code, classification, message and details. */
export const errorRegistry: ErrorRegistry = {
  // A plan Tack built and validates under the same lock failing validation is an internal fault.
  AdapterDisablementValidationError: {
    classification: "internal",
    code: "adapter-disablement-plan-invalid",
  },
  // `--adapter` only narrows a sync to enabled adapters; the operator enables the others first.
  AdapterNotEnabledError: {
    classification: "invalid-configuration",
    message: (error) => adapterNotEnabledMessage(error.adapters),
    next: (error) => [enableAdapters(error.adapters)],
  },
  AdapterDisablementRequiredError: { classification: "domain" },
  BuiltInCopyError: { classification: "persistence" },
  ChoiceProjectNotFoundError: projectNotFound,
  FixedProfileError: { classification: "domain" },
  BundleError: {
    classification: "domain",
    details: (error) => safeFields(error, ["next"]),
    next: (error) => error.next ?? [],
  },
  ChoiceProjectRemovingError: {
    classification: "domain",
    message: (error) =>
      `Project "${error.projectName}" is being removed, so its choices cannot change.`,
  },
  // The request asks a project to hide what it cannot; the user exclude is the one that works.
  ChoiceUserLinkedError: {
    classification: "invalid-invocation",
    details: (error) => ({ subject: safeFields(error, ["message", "next"]) }),
    next: (error) => error.next,
  },
  ExtensionError: {
    // The install a payload needs is outside Tack's reach until the operator acts.
    classification: "invalid-configuration",
    // The extension and the command that installs what it needs, as argv, are public.
    details: (error) => safeFields(error, ["next"]),
    next: (error) => error.next,
  },
  // An extension words its own failure; its details are already public JSON.
  ExtensionFailure: {
    classification: (error) => error.classification,
    details: (error) => error.details ?? {},
    next: (error) => error.next ?? [],
  },
  ExplorerInterruptedError: { classification: "interruption" },
  GitCommandError: { classification: "domain" },
  GitOutputParseError: { classification: "domain", code: "git-output-invalid" },
  HostConfigurationError: { classification: "invalid-configuration" },
  // A request the operator can repair is configuration; a write that failed or a refused
  // removal is a domain failure that changed nothing.
  ImportError: {
    // Repair facts, such as a corrected location, are public at the top level of the diagnostic.
    details: (error) => ({
      ...safeFields(error, ["details", "next"]),
      ...(Predicate.isObject(error.details) ? safeFields(error.details) : {}),
    }),
    next: (error) => error.next ?? [],
    classification: (error) =>
      error.code === "import-write-failed" ||
      error.code === "import-removal-blocked" ||
      error.code === "import-staging-conflict"
        ? "domain"
        : "invalid-configuration",
  },
  ImportFetchError: { classification: "domain" },
  InvocationError: {
    classification: "invalid-invocation",
    // The envelope already names the command.
    details: (error) => safeFields(error, ["command", "next"]),
    next: (error) => error.next ?? [],
  },
  ProfileLayerError: {
    classification: "domain",
    details: ({ findings }) => ({ findings }),
    next: (error) => error.next ?? [],
  },
  // An adapter without the file is a wrong request; a project at the home folder cannot take one.
  ProjectHooksError: {
    classification: (error) =>
      error.code === "project-hooks-unsupported" ? "invalid-invocation" : "domain",
  },
  ProjectNotFoundError: projectNotFound,
  ProjectRefreshEvidenceError: {
    classification: "domain",
    message: (error) =>
      `Project "${error.projectName}" cannot be removed by refresh while managed links or cleanup obligations remain under roots refresh cannot account for: ${error.roots.join(", ")}.`,
  },
  ProjectRegistrationConflictError: {
    classification: "domain",
    message: (error) =>
      error.existingAnchor === error.observedAnchor
        ? `Project "${error.projectName}" is already registered for this repository with different roots or a pending removal. Run \`${argvLine(refreshRegistration(error.projectName))}\` to update its registration.`
        : `Project "${error.projectName}" is already registered for a different repository (${error.existingAnchor}). Choose another project name.`,
    next: (error) =>
      error.existingAnchor === error.observedAnchor ? [refreshRegistration(error.projectName)] : [],
  },
  // A folder left under the new name, such as the reviews of a removed project, is the operator's.
  ProjectFolderTakenError: {
    classification: "domain",
    message: (error) =>
      `The folder ${error.path} already holds files of a project named "${error.newName}", so project "${error.projectName}" keeps its name. Move that folder away, then rename again.`,
  },
  ProjectNameTakenError: {
    classification: "domain",
    message: (error) =>
      `Project "${error.newName}" is already registered. Choose another name, or remove that project first.`,
    next: () => [listProjects],
  },
  ProjectRootOwnershipError: {
    classification: "domain",
    message: (error) =>
      `Root ${error.canonicalRoot} is already registered to project "${error.conflictingProjectName}".`,
  },
  ProjectStorageError: {
    classification: "persistence",
    message: storageFailureMessage,
  },
  ProjectValidationError: {
    classification: "invalid-configuration",
    details: (error) => safeFields(error, ["next"]),
    next: (error) => error.next ?? [],
  },
  ResourceReferenceError: {
    classification: "invalid-configuration",
    details: (error) => ({ candidates: error.candidates }),
    next: (error) => error.next ?? [],
  },
  RemovalProjectNotFoundError: projectNotFound,
  RemovalRootNotFoundError: {
    classification: unresolvedTarget,
    code: "project-root-not-found",
    message: (error) =>
      `Root ${error.canonicalRoot} is not registered to project "${error.projectName}".`,
  },
  // The sources' files hold the fix, as for a declaration that does not validate.
  ResourceNameTakenError: {
    classification: "invalid-configuration",
    diagnostics: (error) => nameTakenReport(error.uses, error.guided).diagnostics,
    next: (error) => nameTakenReport(error.uses, error.guided).next,
  },
  SourceAddRequestError: {
    classification: "invalid-invocation",
    details: (error) => safeFields(error, ["next"]),
    next: (error) => error.next ?? [],
  },
  // The sources' files hold the fix, as for a resource name another source holds.
  SourceNameTakenError: {
    classification: "invalid-configuration",
    details: (error) => safeFields(error, ["next"]),
    next: (error) => error.next ?? [],
  },
  SourcePathConflictError: {
    classification: "domain",
    message: (error) =>
      `Source path ${error.sourcePath} is already registered as source ${error.conflictingRegistrationId}.`,
  },
  SourceRegistrationNotFoundError: {
    classification: "domain",
    message: (error) =>
      `No source registration has id ${error.registrationId}. Run \`${argvLine(listSources)}\` to list registered sources.`,
    next: () => [listSources],
  },
  SourceReferenceError: {
    classification: unresolvedTarget,
    next: () => [listSources],
  },
  SourceRemovalError: { classification: "domain" },
  SourceStorageError: { classification: "persistence", message: storageFailureMessage },
  SourceValidationError: { classification: "invalid-configuration" },
  StateBusyError: {
    classification: "domain",
    code: "state-busy",
    message: (error) =>
      error.ownerPid === undefined
        ? `The state writer lock at ${error.lockPath} has no known owner. Remove it only after confirming no writer is running.`
        : `The state writer lock at ${error.lockPath} records process ${error.ownerPid} as its owner.`,
  },
  StateConfigurationError: {
    classification: "invalid-configuration",
    code: "state-configuration-invalid",
  },
  StateCorruptError: {
    classification: "persistence",
    code: "state-corrupt",
    message: (error) =>
      error.writtenByNewerTack === true
        ? `The state file ${error.statePath} holds fields this release does not know, so a newer tack most likely wrote it: ${oneLine(error.message).replace(/\.$/, "")}. Tack changed nothing in it. Run \`${argvLine(update)}\`.`
        : `The state file ${error.statePath} is corrupt: ${oneLine(error.message).replace(/\.$/, "")}. Tack changed nothing in it. Repair the file by hand, or move it aside and run \`${argvLine(initializeState(error.statePath))}\` to start empty: links it recorded stay on disk, and \`${argvLine(previewSync)}\` reports them as foreign-destination until you remove them.`,
    next: (error) => (error.writtenByNewerTack === true ? [update] : []),
  },
  StateFormatUnsupportedError: {
    classification: "persistence",
    code: "state-format-unsupported",
    message: (error) =>
      `State format ${error.foundFormat} at ${error.statePath} was written by a newer tack. This release reads format ${stateFormat}. Run \`${argvLine(update)}\`.`,
    next: () => [update],
  },
  StateMutationError: {
    classification: "persistence",
    code: "state-mutation-failed",
    message: storageFailureMessage,
  },
  StateNotInitializedError: {
    classification: "invalid-configuration",
    code: "state-not-initialized",
    details: (error) => safeFields(error, ["explicitDirectory"]),
    // The default directory is set up by init; a named one is initialized as it is, never guessed.
    message: (error) =>
      error.explicitDirectory
        ? `Tack state is absent at ${error.statePath}. Run \`${argvLine(initializeState(error.statePath))}\` to initialize this exact directory.`
        : `Tack is not set up on this machine: there is no state at ${error.statePath}. Run \`${argvLine(setUpMachine)}\` to set it up.`,
    next: (error) => [error.explicitDirectory ? initializeState(error.statePath) : setUpMachine],
  },
  StateStorageError: {
    classification: "persistence",
    code: "state-storage-failed",
    // A reader cache is a folder the operator can repair, so its message keeps the cause.
    message: (error) =>
      error.operation === readerCacheRemoval ? error.message : storageFailureMessage,
    next: (error, rerun) => (error.operation === readerCacheRemoval ? [rerun] : []),
  },
  TargetSelectionError: {
    classification: unresolvedTarget,
    details: (error) => safeFields(error, ["next"]),
    next: (error) => error.next ?? [],
  },
};

const internalOutcome: PublicOutcome = {
  classification: "internal",
  diagnostics: [
    {
      code: "internal-error",
      message: "An unexpected internal error occurred.",
      severity: "error",
    },
  ],
};

/** Reads the rule for one tag while keeping the rule's error type correlated with that tag. */
const ruleFor = <K extends HostFailure["_tag"]>(
  tag: K,
): ErrorRule<Extract<HostFailure, { readonly _tag: K }>> => errorRegistry[tag];

/**
 * A failure an extension passed on from its host, as the core's own: a host hands out only the
 * core's failures, and {@link outcomeForError} redacts any tag it does not know.
 */
export const asHostFailure = (error: HostError): HostFailure =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Every host failure is one of the core's own, and an unknown tag still words as an internal failure.
  error as HostFailure;

/**
 * Maps one typed failure to its public outcome through {@link errorRegistry}.
 *
 * @param args The arguments `tack` ran with, for a failure whose next step is to run it again.
 */
export const outcomeForError = (
  error: HostFailure,
  args: ReadonlyArray<string> = [],
): PublicOutcome => {
  const tag = error._tag;
  // Typed failures always carry a registered tag; anything else stays a redacted internal failure.
  if (!Object.hasOwn(errorRegistry, tag)) return internalOutcome;
  const rule: ErrorRule<HostFailure> = ruleFor(tag);
  const ownCode = "code" in error && Predicate.isString(error.code) ? error.code : undefined;
  const code = rule.code ?? ownCode;
  const message =
    typeof rule.message === "function" ? rule.message(error) : (rule.message ?? error.message);
  const next = rule.next?.(error, ["tack", ...args]) ?? [];
  const details = rule.details === undefined ? safeFields(error) : rule.details(error);
  return {
    classification:
      typeof rule.classification === "function" ? rule.classification(error) : rule.classification,
    diagnostics: rule.diagnostics?.(error) ?? [
      {
        code: code ?? "internal-error",
        ...(Object.keys(details).length === 0 ? {} : { details }),
        message: message.length > 0 ? message : "The requested operation cannot be completed.",
        severity: "error",
      },
    ],
    ...(next.length === 0 ? {} : { next }),
  };
};

/** One operand of a command that names several, and the failure it ended with. */
export type ReferenceFailure = {
  readonly reference: string;
  readonly error: HostFailure;
};

const isDetails = (value: Schema.Json | undefined): value is Details => isPlainObject(value);

/** A copy of `record` with `key` set to `value`. */
const withEntry = (record: Details, key: string, value: Schema.Json): Details =>
  Object.fromEntries([...Object.entries(record), [key, value]]);

/** Adds the reference a diagnostic concerns to its `details.subject`. */
const withReference = (details: Schema.Json | undefined, reference: string): Details => {
  const own = isDetails(details) ? details : {};
  const subject = own["subject"];
  return withEntry(
    own,
    "subject",
    withEntry(isDetails(subject) ? subject : {}, "reference", reference),
  );
};

/**
 * The outcome of a command that changes nothing because some of the operands it names failed: one
 * diagnostic per failure, in the order given, each naming its operand in `details.subject.reference`.
 * The classification is the first failure's; `next` holds every fix once.
 */
export const outcomeForReferenceErrors = (
  failures: readonly [ReferenceFailure, ...ReadonlyArray<ReferenceFailure>],
): PublicOutcome => {
  const outcomeOf = ({ reference, error }: ReferenceFailure) => ({
    reference,
    outcome: outcomeForError(error),
  });
  const first = outcomeOf(failures[0]);
  const outcomes = [first, ...failures.slice(1).map(outcomeOf)];
  const next = [
    ...new Map(
      outcomes
        .flatMap(({ outcome }) => outcome.next ?? [])
        .map((command) => [argvLine(command), command] as const),
    ).values(),
  ];
  return {
    classification: first.outcome.classification,
    diagnostics: outcomes.flatMap(({ reference, outcome }) =>
      outcome.diagnostics.map((diagnostic) => ({
        ...diagnostic,
        details: withReference(diagnostic.details, reference),
      })),
    ),
    ...(next.length === 0 ? {} : { next }),
  };
};
