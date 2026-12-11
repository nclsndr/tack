import {
  builtinSourceNames,
  extensionOfBuiltinSource,
  SourceRegistrationIdSchema,
  compareCodeUnits,
} from "@tackup/definitions";
import { declarationWarnings } from "../../domain/sources/source-guidance.ts";
import { guidanceSkillOf, guidanceSkillWarnings } from "../../domain/generated/guidance-skill.ts";
import type { GuidedSourceName } from "../../domain/sources/catalog-schema.ts";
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

const validateSource = Effect.fnUntraced(function* (
  sourcePath: string,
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
    ...declarationWarnings(declaration),
    ...guidanceSkillWarnings(declaration),
  ];
  return { canonicalPath, declaration, ...(warnings.length === 0 ? {} : { warnings }) };
});

type SourceService = {
  readonly builtInSources?: ReadonlyArray<SourceRegistration>;
  readonly nextRegistrationId: Effect.Effect<string>;
  readonly validate: (
    sourcePath: string,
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
    builtInSources,
    nextRegistrationId: random.uuidV4(),
    validate: (sourcePath) =>
      validateSource(sourcePath).pipe(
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
  [...(sourceService.builtInSources ?? []), ...registrations].find(
    (registration) => registration.canonicalPath === canonicalPath,
  );

/** The registration, built-in or registered in `state`, that already holds `canonicalPath`, if any. */
export const registrationHolding = Effect.fnUntraced(function* (
  state: State,
  canonicalPath: string,
) {
  return registrationAt(yield* Source, registrationsFrom(state), canonicalPath);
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
    existing: registrationAt(sourceService, registrationsFrom(state), source.canonicalPath),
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
      SourceStorageError | SourceValidationError
    > {
      const source = yield* sourceService.validate(options.sourcePath);
      const registrations = registrationsFrom(state);
      const existing = registrationAt(sourceService, registrations, source.canonicalPath);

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
      const conflicting = [...(sourceService.builtInSources ?? []), ...registrations].find(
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
  sourceService.validate(registration.canonicalPath).pipe(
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

/**
 * Why the source registered as `source` has no label: `holder` comes first in Tack's state with the
 * same label. A source not registered yet can only be renamed; a registered one can be removed.
 */
const labelClashMessage = (label: string, holder: SourceRegistration, source: SourceRegistration) =>
  `The source label ${label} belongs to the source at ${holder.canonicalPath} (registration ${holder.id}), which comes first in Tack's state, so this source has no label. Rename \`name\` in this source's tack.yaml${source.id === unregisteredId ? "" : `, or remove this source with \`tack source remove ${source.id}\``}.`;

/**
 * {@link resolveSourceLabels}, with the source that holds the label of each source that lost its
 * label to it, found once here.
 */
const resolveLabels = (
  inspections: ReadonlyArray<DeclaredSourceInspection>,
): ReadonlyArray<{
  readonly inspection: DeclaredSourceInspection;
  readonly holder: DeclaredSourceInspection | undefined;
}> => {
  const candidates = inspections.map((inspection) => {
    if (inspection.status === "unhealthy") return undefined;
    const label =
      inspection.registration.bundle === undefined
        ? inspection.declaration.name
        : bundleSourceLabel(inspection.registration.bundle);
    const reserved = inspection.origin !== "builtin" && builtinSourceNames.includes(label);
    return { label, reserved, origin: "declared" as const };
  });
  return inspections.map((inspection, index) => {
    if (inspection.status === "unhealthy") return { inspection, holder: undefined };
    const candidate = candidates[index];
    const label = candidate?.label;
    const reserved = candidate?.reserved === true;
    // The earliest other source that keeps the same label holds it.
    const holderIndex =
      label === undefined || reserved || builtinSourceNames.includes(label)
        ? -1
        : candidates.findIndex(
            (other, otherIndex) =>
              otherIndex < index && other?.label === label && other.reserved === false,
          );
    const holder = holderIndex === -1 ? undefined : inspections[holderIndex];
    const labelIssues =
      candidate?.reserved === true
        ? [
            {
              code: "source-label-reserved" as const,
              message: `The source label ${candidate.label} is reserved for a built-in source. Use its registration ID or choose another name.`,
            },
          ]
        : holder !== undefined && label !== undefined
          ? [
              {
                code: labelClashCode,
                message: labelClashMessage(label, holder.registration, inspection.registration),
              },
            ]
          : [];
    const resolved: DeclaredSourceInspection = {
      ...inspection,
      // A source whose label another holds carries none, so a label names one source alone.
      ...(label === undefined || reserved || holder !== undefined ? {} : { label }),
      labelOrigin:
        reserved || label === undefined
          ? "none"
          : holder !== undefined
            ? "clashing"
            : (candidate?.origin ?? "none"),
      ...(inspection.declaration.description === undefined
        ? {}
        : { description: inspection.declaration.description }),
      ...(inspection.declaration.guidance === undefined
        ? {}
        : { guidance: inspection.declaration.guidance }),
      maintainers: inspection.declaration.maintainers ?? [],
      dependsOn:
        ("depends-on" in inspection.declaration ? inspection.declaration["depends-on"] : []) ?? [],
      ...(labelIssues.length === 0 ? {} : { labelIssues }),
    };
    return { inspection: resolved, holder };
  });
};

/**
 * Adds local labels and reports clashes without changing source health or registration identity.
 * When healthy sources declare one label, the first in `inspections`, the order of the state's
 * registrations, keeps it; each later one has none, with a `source-label-clash` issue that names
 * the source holding it. A built-in source's name is reserved on any other source and gives it no
 * label at all; a name beginning `bundle-` follows the same rules as any other, against the labels
 * of bundle-provided sources too.
 */
export const resolveSourceLabels = (
  inspections: ReadonlyArray<DeclaredSourceInspection>,
): ReadonlyArray<DeclaredSourceInspection> =>
  resolveLabels(inspections).map(({ inspection }) => inspection);

/** A source folder and the declaration it has or would have, which may not be registered yet. */
type StagedSource = { readonly canonicalPath: string; readonly declaration: SourceDeclaration };

/**
 * Stages `source` among the sources of `inspections` with the declaration it has or would have,
 * and resolves their labels. A registered source keeps its registration and its place; one not
 * registered yet comes last, as Tack's state would list it, under `registrationId`, or with no ID
 * when it has none yet. Returns every source resolved, the staged one with the source that holds
 * its label when another does, and as `guided` the name of its guidance skill, if it gets one.
 */
export const stageSourceLabels = (
  inspections: ReadonlyArray<DeclaredSourceInspection>,
  source: StagedSource & { readonly registrationId?: string },
) => {
  const atPath = (inspection: DeclaredSourceInspection) =>
    inspection.registration.canonicalPath === source.canonicalPath;
  const staged: DeclaredSourceInspection = {
    status: "healthy",
    declaration: source.declaration,
    registration: inspections.find(atPath)?.registration ?? {
      id: source.registrationId ?? unregisteredId,
      canonicalPath: source.canonicalPath,
    },
  };
  const resolved = resolveLabels(
    inspections.some(atPath)
      ? inspections.map((inspection) => (atPath(inspection) ? staged : inspection))
      : [...inspections, staged],
  );
  const resolvedStaged = resolved.find(({ inspection }) => atPath(inspection));
  const guidance = guidanceSkillOf({ ...resolvedStaged?.inspection });
  return {
    inspections: resolved.map(({ inspection }) => inspection),
    staged: resolvedStaged,
    guided:
      guidance === undefined
        ? undefined
        : ({ sourcePath: source.canonicalPath, skill: guidance.name } satisfies GuidedSourceName),
  };
};

/**
 * The label a source not yet registered would take beside `inspections`, resolved as
 * `resolveSourceLabels` resolves the registered ones. Undefined when its declared name is
 * reserved or shared, so a `SOURCE:NAME` reference would need its registration ID.
 */
export const prospectiveSourceLabel = (
  inspections: ReadonlyArray<DeclaredSourceInspection>,
  source: StagedSource,
) => stageSourceLabels(inspections, source).staged?.inspection.label;

/**
 * The registered source whose label a source not yet registered would share beside `inspections`,
 * as `resolveSourceLabels` finds a clash; undefined when its declared name clashes with none.
 */
export const sourceHoldingLabel = (
  inspections: ReadonlyArray<DeclaredSourceInspection>,
  source: StagedSource,
) => stageSourceLabels(inspections, source).staged?.holder;

/** Inspects sources retained by one validated state snapshot, keeping healthy declarations. */
export const inspectSources = Effect.fnUntraced(function* (state: State) {
  const sourceService = yield* Source;
  // An extension's built-in source joins the catalog only while the extension is on.
  const builtInSources = (sourceService.builtInSources ?? []).filter((builtin) => {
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
  return resolveSourceLabels(inspections);
});

/** Removes authored declaration data from an inspected source's public facts. */
export const publicSourceInspection = (inspection: DeclaredSourceInspection): SourceInspection => {
  if (inspection.status === "unhealthy") return inspection;
  const { declaration: _declaration, ...health } = inspection;
  return health;
};
