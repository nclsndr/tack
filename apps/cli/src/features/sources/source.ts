import {
  extensionOfBuiltinSource,
  SourceRegistrationIdSchema,
  compareCodeUnits,
} from "@tackup/definitions";
import { andList } from "../../domain/word-lists.ts";
import { guidanceSkillOf, guidanceSkillWarnings } from "../../domain/generated/guidance-skill.ts";
import { guidanceLimitWarnings } from "../../domain/sources/source-guidance.ts";
import type { GuidedSourceName } from "../../domain/sources/catalog-schema.ts";
import { NextCommandsSchema, type NextCommands } from "../../domain/hints/next-commands.ts";
import { RepeatedYamlKeyError, Yaml } from "../../domain/runtime-neutral.ts";
import { bundleSourceLabel } from "../../domain/bundles/bundle-registration.ts";
import { bundleIntegrityIssue } from "./bundle-integrity.ts";
import { fileAccessFailure } from "../file-access.ts";
import { constFalse } from "effect/Function";
import {
  Context,
  Effect,
  FileSystem,
  Path,
  PlatformError,
  Predicate,
  Result,
  Schema,
} from "effect";
import type { SecureRandom } from "effect/crypto";
import {
  SourceHealthErrorCodeSchema,
  SourceStorageErrorCodeSchema,
  SourceValidationErrorCodeSchema,
  SourceRegistrationSchema,
  declarationResourceKeyChoice,
  declarationResourceKeys,
  kindFolderKeys,
  keysAtSourceFolder,
  labelClashCode,
  type DeclarationFormat,
  declarationIssues,
  type SourceDeclaration,
  type SourceRegistration,
  sourceDeclarationVersion,
} from "../../domain/sources/source-schema.ts";
import type {
  DeclaredSourceInspection,
  SourceInspection,
  SourceIssue,
  SourceWarning,
} from "../../domain/sources/source-inspection.ts";
import { SourceCheckReportSchema } from "../../domain/sources/source-check.ts";
import { SyncApplicationSchema, SyncPlanSchema } from "../../domain/reconciliation/sync-schema.ts";
import { mutateState, type StateMutation, type StateOptions } from "../../services/state-store.ts";
import { type State } from "../../domain/state/state-schema.ts";
import { unusedBundleSources } from "../../domain/state/bundle-use.ts";
import { discoverSourceDocs } from "./resource-declarations.ts";
import { kindFoldersAt, undeclaredFoldersMessage } from "./undeclared-folders.ts";
import { fieldLine } from "../../domain/sources/field-line.ts";
import {
  checkDeclarationVersion,
  declarationFileName,
  decodeDeclaration,
  readDeclarationText,
} from "./declaration-file.ts";

/** One issue of a declaration that does not decode, at its line in the declaration's text. */
const DeclarationIssueSchema = Schema.Struct({
  field: Schema.optionalKey(Schema.String),
  message: Schema.String,
  line: Schema.Number,
});

/**
 * Reports a stable validation classification for an unusable source path or declaration. A
 * declaration that does not decode lists each of its issues, and its message joins them.
 */
export class SourceValidationError extends Schema.TaggedError<SourceValidationError>()(
  "SourceValidationError",
  {
    code: SourceValidationErrorCodeSchema,
    message: Schema.String,
    sourcePath: Schema.String,
    issues: Schema.optionalKey(Schema.Array(DeclarationIssueSchema)),
  },
) {}

/** Reports an unexpected platform failure while observing or registering a source. */
export class SourceStorageError extends Schema.TaggedError<SourceStorageError>()(
  "SourceStorageError",
  {
    code: SourceStorageErrorCodeSchema,
    message: Schema.String,
    operation: Schema.String,
    path: Schema.String,
  },
) {}

/** Reports that this version's built-in copy cannot be made in `path`, the folder that holds the copies. */
export class BuiltInCopyError extends Schema.TaggedError<BuiltInCopyError>()("BuiltInCopyError", {
  code: Schema.Literal("builtin-copy-failed"),
  message: Schema.String,
  path: Schema.String,
}) {}

/** Reports an explicit relocation for an unknown registration identity. */
export class SourceRegistrationNotFoundError extends Schema.TaggedError<SourceRegistrationNotFoundError>()(
  "SourceRegistrationNotFoundError",
  {
    code: Schema.Literal("registration-not-found"),
    registrationId: Schema.String,
  },
) {}

/** Reports an explicit relocation onto another registration's canonical path. */
export class SourcePathConflictError extends Schema.TaggedError<SourcePathConflictError>()(
  "SourcePathConflictError",
  {
    code: Schema.Literal("source-path-already-registered"),
    conflictingRegistrationId: Schema.String,
    registrationId: Schema.String,
    sourcePath: Schema.String,
  },
) {}

/**
 * Why a command would leave a source sharing its label with another source, so that none of them
 * keeps it: `source add` and `source relocate` refuse the source, `extension enable` the extension.
 * The sources' `tack.yaml` files hold the fix, and the command writes nothing.
 */
export class SourceNameTakenError extends Schema.TaggedError<SourceNameTakenError>()(
  "SourceNameTakenError",
  {
    code: Schema.Literal("source-name-taken"),
    message: Schema.String,
    /** The command to run again once the label is free, as argv. */
    next: Schema.optionalKey(NextCommandsSchema),
  },
) {}

/** Reports an unhealthy registration whose currently observed identity or location changed. */
class SourceHealthError extends Schema.TaggedError<SourceHealthError>()("SourceHealthError", {
  code: SourceHealthErrorCodeSchema,
  message: Schema.String,
  sourcePath: Schema.String,
}) {}

export type RegisterSourceOptions = {
  readonly sourcePath: string;
};

export type RelocateSourceOptions = RegisterSourceOptions & {
  readonly registrationId: string;
};

/** The response family both `source add` and `source relocate` report. */
const SourceRegistrationKindSchema = Schema.Literal("source-registration");

/**
 * The `source add` payload: the registration, the healthy docs resources the source declares, its
 * check, the declaration file it created when there was none, and the delivery of its resources.
 */
export const SourceRegistrationPayloadSchema = Schema.Struct({
  kind: SourceRegistrationKindSchema,
  alreadyRegistered: Schema.Boolean,
  docs: Schema.Array(Schema.Struct({ name: Schema.String })),
  registration: SourceRegistrationSchema,
  /** What a `SOURCE:NAME` reference types for the source: its label, or its registration ID. */
  name: Schema.String,
  inspection: Schema.optionalKey(SourceCheckReportSchema),
  scaffolded: Schema.optionalKey(Schema.String),
  delivery: SyncPlanSchema.annotate({
    description:
      "The sync that delivered the source after registering it, as `sync --all --source` plans it: its links and docs mounts in every project and for the user, and no other source's.",
  }),
  delivered: SyncApplicationSchema.annotate({
    description: "What applying that delivery changed.",
  }),
});

/** The registration ID a `source add` preview's delivery names the source by. */
export const SourceDeliveryIdSchema = SourceRegistrationIdSchema.annotate({
  description:
    "The registration ID the delivery names the source by: its own when it is registered already, otherwise a provisional one that --apply replaces.",
});

/** The delivery a `source add` preview shows: what its `--apply` links for the source, and nothing else. */
export const SourceDeliveryPlanSchema = SyncPlanSchema.annotate({
  description:
    "The links and docs mounts --apply makes for the source in every project and for the user, as `sync --all --source` plans them; no other source's. A source not registered yet carries a provisional registration ID, which --apply replaces.",
});

/**
 * The `source add` preview for a source that has its tack.yaml: where it is, the name a
 * `SOURCE:NAME` reference would type (absent when it would need the registration ID), whether it is
 * registered already, its check, and the delivery its `--apply` runs. Nothing is written until
 * `--apply`.
 */
export const SourceRegistrationPlanSchema = Schema.Struct({
  kind: Schema.Literal("source-registration-plan"),
  sourcePath: Schema.String,
  name: Schema.optionalKey(Schema.String),
  alreadyRegistered: Schema.Boolean,
  inspection: SourceCheckReportSchema,
  delivery: SourceDeliveryPlanSchema,
  registrationId: SourceDeliveryIdSchema,
});

/** What registering one source reports, before its name, check, scaffold and delivery are added. */
export type SourceMutationResult = Omit<
  typeof SourceRegistrationPayloadSchema.Type,
  "kind" | "name" | "inspection" | "scaffolded" | "delivery" | "delivered"
>;

/** Lists the healthy docs a validated declaration provides. */
const declaredDocs = (registration: SourceRegistration, declaration: SourceDeclaration) =>
  discoverSourceDocs(registration, declaration).pipe(
    Effect.map(({ entries }) =>
      entries
        .map((entry) => ({ name: entry.address.name }))
        .sort((left, right) => compareCodeUnits(left.name, right.name)),
    ),
  );

/** The `source relocate` payload: the registration and whether its path changed. */
export const SourceRelocationPayloadSchema = Schema.Struct({
  kind: SourceRegistrationKindSchema,
  registration: SourceRegistrationSchema,
  relocated: Schema.Boolean,
});

/** What relocating one source reports. */
export type SourceRelocationResult = Omit<typeof SourceRelocationPayloadSchema.Type, "kind">;

const sourceIssueDetails = (
  issue: SourceHealthError | SourceStorageError | SourceValidationError,
): SourceIssue => ({
  code: issue.code,
  message: issue.message,
  ...("operation" in issue ? { operation: issue.operation } : {}),
  ...("path" in issue ? { path: issue.path } : {}),
  ...("sourcePath" in issue ? { sourcePath: issue.sourcePath } : {}),
});

type ValidatedSource = Omit<SourceRegistration, "id"> & {
  readonly declaration: SourceDeclaration;
  /** Heads-ups that leave a healthy source healthy. */
  readonly warnings?: ReadonlyArray<SourceWarning>;
};

const noResourcesWarning: SourceWarning = {
  code: "source-declares-no-resources",
  message: `This source declares no resources, so nothing from it is cataloged. Use the manage-tack-sources skill, or add ${declarationResourceKeyChoice} entries to its tack.yaml.`,
};

/** How many declarations a resource key holds; a value that is not a list counts as declared. */
const declaredCount = (value: unknown) =>
  value === undefined ? 0 : Array.isArray(value) ? value.length : 1;

const registrationsFrom = (state: {
  readonly data: { readonly sources: ReadonlyArray<SourceRegistration> };
}) => state.data.sources;

const isPlatformReason = (error: PlatformError.PlatformError, reason: string) => {
  return error.reason._tag === reason;
};

const platformError = (
  code: "declaration-access-failed" | "source-access-failed",
  operation: string,
  path: string,
  error: PlatformError.PlatformError,
) =>
  new SourceStorageError({
    code,
    message: error.message,
    operation,
    path,
  });

/**
 * A file a command reads or writes in a source folder cannot be accessed. The diagnostic names the
 * path the failed call touched, and the message gives the reason.
 */
export const sourceFileFailure =
  (operation: string, fallbackPath: string) => (error: PlatformError.PlatformError) => {
    const failure = fileAccessFailure(error, fallbackPath);
    return new SourceStorageError({
      code: "source-access-failed",
      message: `Tack could not access ${failure.path}: ${failure.explanation}.`,
      operation,
      path: failure.path,
    });
  };

/** Why a folder that holds `SKILL.md` cannot be a folder of skills, and what to do instead. */
export const oneSkillMessage = (folder: string) =>
  `${folder} holds SKILL.md, so it is one skill, not a folder of skills. Register the folder that holds it, or import it into a source with tack import add.`;

/**
 * The source at `sourcePath`, its declaration and its warnings. `label` is the label it is known
 * by when that is not its `name`, as for a bundle's source: its guidance skill takes it.
 */
const validateSource = Effect.fnUntraced(function* (
  sourcePath: string,
  label?: string,
): Effect.fn.Return<
  ValidatedSource,
  SourceStorageError | SourceValidationError,
  FileSystem.FileSystem | Path.Path
> {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const resolvedPath = path.resolve(sourcePath);
  const canonicalPath = yield* fileSystem.realPath(resolvedPath).pipe(
    Effect.mapError((error) =>
      isPlatformReason(error, "NotFound")
        ? new SourceValidationError({
            code: "source-missing",
            message: "The source does not exist.",
            sourcePath: resolvedPath,
          })
        : platformError("source-access-failed", "resolve source path", resolvedPath, error),
    ),
  );
  const sourceInfo = yield* fileSystem.stat(canonicalPath).pipe(
    Effect.mapError((error) =>
      isPlatformReason(error, "NotFound")
        ? new SourceValidationError({
            code: "source-missing",
            message: "The source does not exist.",
            sourcePath: canonicalPath,
          })
        : platformError("source-access-failed", "inspect source path", canonicalPath, error),
    ),
  );

  if (sourceInfo.type !== "Directory") {
    return yield* new SourceValidationError({
      code: "source-not-directory",
      message: "The source path is not a directory.",
      sourcePath: canonicalPath,
    });
  }

  const declarationPath = path.join(canonicalPath, declarationFileName);
  const encodedDeclaration = yield* readDeclarationText(canonicalPath).pipe(
    Effect.mapError((error) =>
      isPlatformReason(error, "NotFound")
        ? new SourceValidationError({
            code: "declaration-missing",
            message: "The source does not contain tack.yaml.",
            sourcePath: canonicalPath,
          })
        : platformError(
            "declaration-access-failed",
            "read source declaration",
            declarationPath,
            error,
          ),
    ),
  );
  const parsedDeclaration = yield* Effect.fromResult(
    Result.mapError(
      Yaml.read(encodedDeclaration),
      (failure) =>
        new SourceValidationError({
          code: "declaration-malformed",
          message: Yaml.failure(failure),
          sourcePath: canonicalPath,
          // A repeated key is located at its second occurrence, which is the one to remove.
          ...(failure instanceof RepeatedYamlKeyError
            ? { issues: [{ message: failure.message, line: failure.lines[1] }] }
            : {}),
        }),
    ),
  );
  return yield* validateDeclaration(canonicalPath, {
    text: encodedDeclaration,
    parsed: parsedDeclaration,
    format: "yaml",
    label,
  });
});

/** A declaration's text, which locates each issue, and the value the text parses to. */
export type DeclarationDocument = {
  readonly text: string;
  readonly parsed: unknown;
  /** How the text is written, so a fix the refusal shows is written the same way. */
  readonly format: DeclarationFormat;
  /**
   * Whether a declaration without `version` takes the one Tack reads, as the JSON of
   * `source add --config` does. A fix a refusal shows leaves it out, as the text did.
   */
  readonly versionOptional?: boolean;
  /**
   * The label the source is known by when it is not its `name`, as a bundle's source is: its
   * guidance skill takes it.
   */
  readonly label?: string | undefined;
};

/**
 * Validates a parsed declaration for the source folder at `canonicalPath`, whether it was read
 * from the folder's tack.yaml or submitted to `source add --config`: its shape, every schema issue
 * at once at its line in the text, and the layout rules that need the folder.
 */
export const validateDeclaration = Effect.fnUntraced(function* (
  canonicalPath: string,
  document: DeclarationDocument,
): Effect.fn.Return<ValidatedSource, SourceValidationError, FileSystem.FileSystem | Path.Path> {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const parsedDeclaration = document.parsed;
  if (Predicate.isObject(parsedDeclaration) === false) {
    return yield* new SourceValidationError({
      code: "declaration-root-not-mapping",
      message: "The source declaration root must be a mapping.",
      sourcePath: canonicalPath,
    });
  }

  if (checkDeclarationVersion(parsedDeclaration, [sourceDeclarationVersion]) === false) {
    return yield* new SourceValidationError({
      code: "declaration-version-unsupported",
      message: "The source declaration version is not supported.",
      sourcePath: canonicalPath,
    });
  }

  const versioned =
    document.versionOptional === true &&
    Predicate.hasProperty(parsedDeclaration, "version") === false
      ? { version: sourceDeclarationVersion, ...parsedDeclaration }
      : parsedDeclaration;
  const declaration = yield* decodeDeclaration(versioned).pipe(
    Effect.mapError((cause) => {
      const issues = declarationIssues(
        parsedDeclaration,
        cause,
        path.basename(canonicalPath),
        document.format,
      ).map((issue) => ({ ...issue, line: fieldLine(document.text, issue.field) }));
      return new SourceValidationError({
        code: "declaration-schema-invalid",
        message: issues.map((issue) => issue.message).join("\n"),
        sourcePath: canonicalPath,
        issues,
      });
    }),
  );

  // A skills entry "." makes the source folder a folder of skills, so it cannot be one skill.
  if (
    keysAtSourceFolder(declaration).includes("skills") &&
    (yield* fileSystem
      .exists(path.join(canonicalPath, "SKILL.md"))
      .pipe(Effect.orElseSucceed(constFalse))) === true
  )
    return yield* new SourceValidationError({
      code: "source-is-one-skill",
      message: oneSkillMessage(canonicalPath),
      sourcePath: canonicalPath,
    });

  const hasResourceKey = kindFolderKeys.some((key) => declaration[key] !== undefined);
  const declaresNothing = declarationResourceKeys.every(
    (key) => declaredCount(declaration[key]) === 0,
  );
  // Only a declaration with no resource key, or no entry at all, needs to look at the layout.
  const kindFolders =
    hasResourceKey === false || declaresNothing ? yield* kindFoldersAt(canonicalPath) : [];
  if (hasResourceKey === false && kindFolders.length > 0)
    return yield* new SourceValidationError({
      code: "declaration-resources-undeclared",
      message: undeclaredFoldersMessage(kindFolders),
      sourcePath: canonicalPath,
    });

  const warnings = [
    ...(declaresNothing && kindFolders.length === 0 ? [noResourcesWarning] : []),
    ...guidanceLimitWarnings(declaration),
    ...guidanceSkillWarnings(declaration, document.label ?? declaration.name),
  ];
  return { canonicalPath, declaration, ...(warnings.length === 0 ? {} : { warnings }) };
});

type SourceService = {
  /** The sources the running Tack ships, the core's first; reading them may make their copy. */
  readonly builtInSources: Effect.Effect<ReadonlyArray<SourceRegistration>, BuiltInCopyError>;
  readonly nextRegistrationId: Effect.Effect<string>;
  /** Validates the source at `sourcePath`, known by `label` when that is not its `name`. */
  readonly validate: (
    sourcePath: string,
    label?: string,
  ) => Effect.Effect<ValidatedSource, SourceStorageError | SourceValidationError>;
};

/** External source inspection and identity operations used by source workflows. */
export class Source extends Context.Service<Source, SourceService>()(
  "tack/cli/features/sources/source/Source",
) {}

/** Builds source operations over explicit platform services. */
export const makeSourceService = (
  random: SecureRandom.SecureRandom["Service"],
  fileSystem: FileSystem.FileSystem,
  path: Path.Path,
  builtInSources: ReadonlyArray<SourceRegistration> = [],
): Source["Service"] =>
  Source.of({
    builtInSources: Effect.succeed(builtInSources),
    nextRegistrationId: random.uuidV4(),
    validate: (sourcePath, label) =>
      validateSource(sourcePath, label).pipe(
        Effect.provideService(FileSystem.FileSystem, fileSystem),
        Effect.provideService(Path.Path, path),
      ),
  });

/** The registration, built-in or registered, that already holds `canonicalPath`, if any. */
const registrationAt = (
  sourceService: Source["Service"],
  registrations: ReadonlyArray<SourceRegistration>,
  canonicalPath: string,
) =>
  Effect.map(sourceService.builtInSources, (builtIns) =>
    [...builtIns, ...registrations].find(
      (registration) => registration.canonicalPath === canonicalPath,
    ),
  );

/** The registration, built-in or registered in `state`, that already holds `canonicalPath`, if any. */
export const registrationHolding = Effect.fnUntraced(function* (
  state: State,
  canonicalPath: string,
) {
  return yield* registrationAt(yield* Source, registrationsFrom(state), canonicalPath);
});

/**
 * What registering a declared source would do, without writing: the validated source, and the
 * registration that already holds it in `state`.
 */
export const planSourceRegistration = Effect.fnUntraced(function* (
  state: State,
  sourcePath: string,
) {
  const sourceService = yield* Source;
  const source = yield* sourceService.validate(sourcePath);
  return {
    source,
    existing: yield* registrationAt(sourceService, registrationsFrom(state), source.canonicalPath),
  };
});

/** Registers a declared source by canonical path, returning the existing identity on repeats. */
export const registerSource = Effect.fn("sources.registerSource")(function* (
  stateOptions: StateOptions,
  options: RegisterSourceOptions,
) {
  const sourceService = yield* Source;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const listDocs = (registration: SourceRegistration, declaration: SourceDeclaration) =>
    declaredDocs(registration, declaration).pipe(
      Effect.provideService(FileSystem.FileSystem, fileSystem),
      Effect.provideService(Path.Path, path),
    );
  return yield* mutateState(stateOptions, (state) =>
    Effect.gen(function* (): Effect.fn.Return<
      StateMutation<SourceMutationResult>,
      BuiltInCopyError | SourceStorageError | SourceValidationError
    > {
      const source = yield* sourceService.validate(options.sourcePath);
      const registrations = registrationsFrom(state);
      const existing = yield* registrationAt(sourceService, registrations, source.canonicalPath);

      if (existing !== undefined) {
        return {
          state,
          value: {
            alreadyRegistered: true,
            docs: yield* listDocs(existing, source.declaration),
            registration: existing,
          },
        } satisfies StateMutation<SourceMutationResult>;
      }

      const id = yield* sourceService.nextRegistrationId;
      const registration = { id, canonicalPath: source.canonicalPath } satisfies SourceRegistration;

      return {
        state: {
          ...state,
          data: {
            ...state.data,
            sources: [...registrations, registration],
          },
        },
        value: {
          alreadyRegistered: false,
          docs: yield* listDocs(registration, source.declaration),
          registration,
        },
      } satisfies StateMutation<SourceMutationResult>;
    }),
  );
});

/** Moves an existing registration to a validated canonical path while preserving its identity. */
export const relocateSource = Effect.fn("sources.relocateSource")(function* (
  stateOptions: StateOptions,
  options: RelocateSourceOptions,
) {
  const sourceService = yield* Source;
  return yield* mutateState(stateOptions, (state) =>
    Effect.gen(function* (): Effect.fn.Return<
      StateMutation<SourceRelocationResult>,
      | BuiltInCopyError
      | SourcePathConflictError
      | SourceRegistrationNotFoundError
      | SourceStorageError
      | SourceValidationError
    > {
      const registrations = registrationsFrom(state);
      const existing = registrations.find(
        (registration) => registration.id === options.registrationId,
      );

      if (existing === undefined) {
        return yield* new SourceRegistrationNotFoundError({
          code: "registration-not-found",
          registrationId: options.registrationId,
        });
      }

      if (existing.bundle !== undefined)
        return yield* new SourceValidationError({
          code: "source-missing",
          sourcePath: options.sourcePath,
          message:
            "Bundle-provided sources retain verified payload identity and cannot be relocated. Reapply the artifact in its dedicated context.",
        });
      const source = yield* sourceService.validate(options.sourcePath);
      const conflicting = [...(yield* sourceService.builtInSources), ...registrations].find(
        (registration) =>
          registration.id !== existing.id && registration.canonicalPath === source.canonicalPath,
      );

      if (conflicting !== undefined) {
        return yield* new SourcePathConflictError({
          code: "source-path-already-registered",
          conflictingRegistrationId: conflicting.id,
          registrationId: existing.id,
          sourcePath: source.canonicalPath,
        });
      }

      const relocated = existing.canonicalPath !== source.canonicalPath;
      const registration = {
        ...existing,
        canonicalPath: source.canonicalPath,
      } satisfies SourceRegistration;
      const nextState =
        relocated === true
          ? {
              ...state,
              data: {
                ...state.data,
                sources: registrations.map((candidate) =>
                  candidate.id === registration.id ? registration : candidate,
                ),
              },
            }
          : state;

      return {
        state: nextState,
        value: { registration, relocated },
      } satisfies StateMutation<SourceRelocationResult>;
    }),
  );
});

const inspectSource = (registration: SourceRegistration, sourceService: Source["Service"]) =>
  sourceService.validate(registration.canonicalPath, bundleLabelOf(registration)).pipe(
    Effect.map((source): DeclaredSourceInspection => {
      if (source.canonicalPath !== registration.canonicalPath) {
        return {
          issue: sourceIssueDetails(
            new SourceHealthError({
              code: "source-location-changed",
              message: "The registered path now resolves to a different canonical location.",
              sourcePath: registration.canonicalPath,
            }),
          ),
          registration,
          status: "unhealthy",
        };
      }

      return {
        declaration: source.declaration,
        registration,
        status: "healthy",
        ...(source.warnings === undefined ? {} : { warnings: source.warnings }),
      };
    }),
    Effect.catch((issue) =>
      Effect.succeed({
        issue: sourceIssueDetails(issue),
        registration,
        status: "unhealthy",
      } satisfies DeclaredSourceInspection),
    ),
  );

/** The registration ID of a source not registered yet, which no command can name it by. */
const unregisteredId = "";

/** A source that declares a label, and whether it is registered, so a command can name it. */
type LabelSharer = {
  readonly inspection: Pick<DeclaredSourceInspection, "registration" | "origin">;
  readonly registered: boolean;
};

/**
 * A source in a label clash: its folder, then that it is built in, or its registration ID once it
 * has one.
 */
export const clashingSourceText = ({ inspection, registered }: LabelSharer) =>
  inspection.origin === "builtin"
    ? `the built-in source at ${inspection.registration.canonicalPath}`
    : registered === false
      ? `the source at ${inspection.registration.canonicalPath}`
      : `the source at ${inspection.registration.canonicalPath} (registration ${inspection.registration.id})`;

/**
 * The fix for a label clash: a new `name` in a `tack.yaml`, or the removal of a registered source.
 * A built-in source cannot change its name, so when one shares it, every other source must give
 * it up.
 */
const labelClashFix = (sharing: ReadonlyArray<LabelSharer>) => {
  const others = sharing.filter(({ inspection }) => inspection.origin !== "builtin");
  const removable = others.filter(({ registered }) => registered === true).length;
  const remove = "with `tack source remove <registration ID>`";
  if (others.length === sharing.length)
    return `Rename \`name\` in the tack.yaml of one of them${removable === 0 ? "" : `, or remove ${removable === sharing.length ? "one of them" : "a registered one"} ${remove}`}.`;
  return `A built-in source cannot change its name: rename \`name\` in the tack.yaml of ${andList(others.map(clashingSourceText))}${removable === 0 ? "" : `, or remove each registered one ${remove}`}.`;
};

/**
 * Why every source of `sharing`, which all declare `label`, has none of it while they share it,
 * and the fix, which names only a source that can change: never a built-in one. Every report of a
 * label clash words it so; the refusal of a command that would make one, {@link refuseSharedLabel},
 * says that the source it stages cannot take the label, with the same fix when that source is
 * built in.
 */
const labelClashMessage = (label: string, sharing: ReadonlyArray<LabelSharer>) =>
  `The label ${label} is declared by ${andList(sharing.map(clashingSourceText))}, and a label names one source alone, so none of them has it while they share it. ${labelClashFix(sharing)}`;

/** The label of the bundle that provided the source of `registration`, if a bundle did. */
const bundleLabelOf = (registration: SourceRegistration) =>
  registration.bundle === undefined ? undefined : bundleSourceLabel(registration.bundle);

/** The label a healthy source declares: its `name`, or the label of the bundle that provided it. */
export const declaredLabelOf = (
  inspection: Extract<DeclaredSourceInspection, { readonly status: "healthy" }>,
) => bundleLabelOf(inspection.registration) ?? inspection.declaration.name;

/** The other healthy sources of `inspections` that declare the label `inspection` declares. */
export const labelSharers = (
  inspection: Extract<DeclaredSourceInspection, { readonly status: "healthy" }>,
  inspections: ReadonlyArray<DeclaredSourceInspection>,
) =>
  inspections.filter(
    (other) =>
      other !== inspection &&
      other.status === "healthy" &&
      declaredLabelOf(other) === declaredLabelOf(inspection),
  );

/**
 * {@link resolveSourceLabels}, with the other healthy sources that declare the label of each
 * source, found once here. `isRegistered` tells a source registered in Tack's state from one a
 * command stages, which a message names by its folder alone.
 */
const resolveLabels = (
  inspections: ReadonlyArray<DeclaredSourceInspection>,
  isRegistered: (inspection: DeclaredSourceInspection) => boolean = () => true,
): ReadonlyArray<{
  readonly inspection: DeclaredSourceInspection;
  readonly sharing: ReadonlyArray<DeclaredSourceInspection>;
}> =>
  inspections.map((inspection) => {
    if (inspection.status === "unhealthy") return { inspection, sharing: [] };
    const label = declaredLabelOf(inspection);
    const sharing = labelSharers(inspection, inspections);
    const resolved: DeclaredSourceInspection = {
      ...inspection,
      // A source that shares its label carries none, so a label names one source alone.
      ...(sharing.length === 0
        ? { label, labelOrigin: "declared" }
        : {
            labelOrigin: "clashing",
            labelIssues: [
              {
                code: labelClashCode,
                label,
                message: labelClashMessage(
                  label,
                  inspections
                    .filter((other) => other === inspection || sharing.includes(other))
                    .map((other) => ({ inspection: other, registered: isRegistered(other) })),
                ),
              },
            ],
          }),
      ...(inspection.declaration.description === undefined
        ? {}
        : { description: inspection.declaration.description }),
      ...(inspection.declaration.guidance === undefined
        ? {}
        : { guidance: inspection.declaration.guidance }),
      maintainers: inspection.declaration.maintainers ?? [],
      dependsOn:
        ("depends-on" in inspection.declaration ? inspection.declaration["depends-on"] : []) ?? [],
    };
    return { inspection: resolved, sharing };
  });

/**
 * Adds local labels and reports clashes without changing source health or registration identity.
 * When healthy sources declare one label, none of them keeps it: each has none, with a
 * `source-label-clash` issue that names every source that declares it. A built-in source holds its
 * label as any other source does, and a name beginning `bundle-` follows the same rules as any
 * other, against the labels of bundle-provided sources too.
 */
export const resolveSourceLabels = (
  inspections: ReadonlyArray<DeclaredSourceInspection>,
): ReadonlyArray<DeclaredSourceInspection> =>
  resolveLabels(inspections).map(({ inspection }) => inspection);

/**
 * A source folder and the declaration it has or would have, which may not be registered yet, and
 * the registration ID it is staged under, if any.
 */
type StagedSource = {
  readonly canonicalPath: string;
  readonly declaration: SourceDeclaration;
  readonly registrationId?: string;
};

/**
 * Stages `sources` among the sources of `inspections`, each with the declaration it has or would
 * have, and resolves their labels. A staged source takes the place of the source of `inspections`
 * at its folder, or under its registration ID, and keeps that registration at its folder, as a
 * relocated source does; any other comes last, as Tack's state would list it, under its
 * `registrationId`, or with no ID when it has none yet, and a message names it by its folder.
 * Returns every source resolved, and each staged one, in the order of `inspections`, with the
 * other sources that declare its label and as `guided` the name of its guidance skill, if it gets
 * one.
 */
export const stageSourceLabels = (
  inspections: ReadonlyArray<DeclaredSourceInspection>,
  sources: ReadonlyArray<StagedSource>,
) => {
  const isStaged = (source: StagedSource, registration: SourceRegistration) =>
    registration.canonicalPath === source.canonicalPath ||
    registration.id === source.registrationId;
  const asStaged = (
    source: StagedSource,
    inspection: Pick<DeclaredSourceInspection, "registration" | "origin">,
  ): DeclaredSourceInspection => ({
    status: "healthy",
    declaration: source.declaration,
    registration: { ...inspection.registration, canonicalPath: source.canonicalPath },
    ...(inspection.origin === undefined ? {} : { origin: inspection.origin }),
  });
  const present = inspections.map((inspection) => {
    const source = sources.find((staged) => isStaged(staged, inspection.registration));
    return source === undefined ? inspection : asStaged(source, inspection);
  });
  const added = sources
    .filter((source) =>
      inspections.every((inspection) => isStaged(source, inspection.registration) === false),
    )
    .map((source) =>
      asStaged(source, {
        registration: {
          id: source.registrationId ?? unregisteredId,
          canonicalPath: source.canonicalPath,
        },
      }),
    );
  const resolved = resolveLabels(
    [...present, ...added],
    (inspection) => added.includes(inspection) === false,
  );
  return {
    inspections: resolved.map(({ inspection }) => inspection),
    staged: resolved
      .filter(({ inspection }) =>
        sources.some((source) => source.canonicalPath === inspection.registration.canonicalPath),
      )
      .map((resolution) => {
        const guidance = guidanceSkillOf({ ...resolution.inspection });
        return {
          ...resolution,
          guided:
            guidance === undefined
              ? undefined
              : ({
                  sourcePath: resolution.inspection.registration.canonicalPath,
                  skill: guidance.name,
                } satisfies GuidedSourceName),
        };
      }),
  };
};

/**
 * Fails with {@link SourceNameTakenError} when `staged`, a source a command would add, move or
 * switch on, declares the label of `sharing`, sources present: they keep it, and the command
 * writes nothing. The fix renames the staged source, or, as a built-in one cannot change its name,
 * the sources that hold its label. `next` is the command to run again once the label is free.
 */
export const refuseSharedLabel = (
  staged: {
    readonly inspection: DeclaredSourceInspection;
    readonly sharing: ReadonlyArray<DeclaredSourceInspection>;
  },
  next?: NextCommands,
) => {
  const { inspection, sharing } = staged;
  if (inspection.status === "unhealthy" || sharing.length === 0) return Effect.void;
  const holders = sharing.map((other) => ({ inspection: other, registered: true }));
  const fix =
    inspection.origin === "builtin"
      ? labelClashFix([{ inspection, registered: true }, ...holders])
      : "Give it another `name`.";
  return Effect.fail(
    new SourceNameTakenError({
      code: "source-name-taken",
      message: `The label ${declaredLabelOf(inspection)} is declared by ${andList(holders.map(clashingSourceText))} already, and a label names one source alone, so ${clashingSourceText({ inspection, registered: false })} cannot take it. Tack changed nothing. ${fix}`,
      ...(next === undefined ? {} : { next }),
    }),
  );
};

/** Inspects sources retained by one validated state snapshot, keeping healthy declarations. */
export const inspectSources = Effect.fnUntraced(function* (state: State) {
  const sourceService = yield* Source;
  // An extension's built-in source joins the catalog only while the extension is on.
  const builtInSources = (yield* sourceService.builtInSources).filter((builtin) => {
    const extension = extensionOfBuiltinSource(builtin.id);
    return extension === undefined || state.data.enabledExtensions?.includes(extension) === true;
  });
  const registeredSources = registrationsFrom(state).filter((registration) =>
    builtInSources.every((builtin) => builtin.canonicalPath !== registration.canonicalPath),
  );
  const inspections = yield* Effect.forEach(
    [...builtInSources, ...registeredSources],
    (registration) =>
      Effect.gen(function* () {
        const issue = yield* bundleIntegrityIssue(registration, state.data.sources);
        if (issue !== undefined)
          return {
            status: "unhealthy" as const,
            registration,
            issue: { code: "source-bundle-changed" as const, message: issue },
          };
        const inspected = yield* inspectSource(registration, sourceService);
        return registration.bundle === undefined
          ? inspected
          : { ...inspected, origin: "bundle" as const };
      }).pipe(
        Effect.map((inspection): DeclaredSourceInspection =>
          builtInSources.find((builtin) => builtin.canonicalPath === registration.canonicalPath) !==
          undefined
            ? { ...inspection, origin: "builtin" }
            : inspection,
        ),
      ),
  );
  return withUnusedBundles(resolveSourceLabels(inspections), unusedBundleSources(state));
});

/**
 * `inspections` with each healthy bundle-provided source that `unused` names marked as
 * `unusedBundle`, and no other: nothing uses it, so it holds no name. A snapshot whose state uses
 * other bundle revisions than the one it reuses the inspections of marks them again so.
 */
export const withUnusedBundles = (
  inspections: ReadonlyArray<DeclaredSourceInspection>,
  unused: ReadonlyArray<string>,
): ReadonlyArray<DeclaredSourceInspection> =>
  inspections.map((inspection): DeclaredSourceInspection => {
    const { unusedBundle: _unused, ...unmarked } = inspection;
    return inspection.status === "healthy" &&
      inspection.origin === "bundle" &&
      unused.includes(inspection.registration.id)
      ? { ...inspection, unusedBundle: true }
      : unmarked;
  });

/** Removes authored declaration data from an inspected source's public facts. */
export const publicSourceInspection = (inspection: DeclaredSourceInspection): SourceInspection => {
  if (inspection.status === "unhealthy") return inspection;
  const { declaration: _declaration, unusedBundle: _unused, ...health } = inspection;
  return health;
};
