import { RepeatedYamlKeyError, Yaml, type YamlFailure } from "../../domain/runtime-neutral.ts";
import { andList } from "../../domain/word-lists.ts";
import { Effect, Predicate, Result, Schema, SchemaIssue } from "effect";
import { checkDeclarationVersion } from "./declaration-file.ts";
import {
  SkillFrontmatterSchema,
  SkillNameSchema,
  MetadataCarrierSchema,
  CatalogQuarantineReasonSchema,
  HookEventsSchema,
  TackMetadataSchema,
  resourceMetadataVersion,
  type SkillCatalogEntry,
} from "../../domain/sources/catalog-schema.ts";
import {
  dependencyTargetKinds,
  resourceKinds,
  ResourceKindSchema,
  type ActivationKind,
} from "../../domain/resources/kinds.ts";
import { resourceReferenceParts } from "../../domain/references/resource-reference.ts";
import { SourceLabelSchema } from "../../domain/sources/source-schema.ts";
import { isNegativeZero, parseExactJson, rawNumbersIn } from "../../domain/identity/exact-json.ts";
import { unkeptHookPart } from "../../domain/settings-entries/settings-document.ts";

/** Whether a reference's source part is a label, never a registration ID. */
const isSourceLabel = Schema.is(SourceLabelSchema);

/** The kinds a dependency can name, as a sentence lists them: `skill and agent`. */
const dependencyTargetKindList = andList(dependencyTargetKinds);

type YamlMappingErrorCodes =
  | {
      readonly malformed: "skill-frontmatter-yaml-malformed";
      readonly root: "skill-frontmatter-root-not-mapping";
    }
  | {
      readonly malformed: "skill-metadata-yaml-malformed";
      readonly root: "skill-metadata-root-not-mapping";
    }
  | {
      readonly malformed: "agent-frontmatter-invalid";
      readonly root: "agent-frontmatter-invalid";
    };

/** A stable parse failure for one discovered resource candidate: a skill or an agent. */
export class CatalogCandidateError extends Schema.TaggedError<CatalogCandidateError>()(
  "CatalogCandidateError",
  {
    code: CatalogQuarantineReasonSchema,
    field: Schema.optionalKey(Schema.String),
    message: Schema.String,
  },
) {}

/** The inputs needed to parse one `SKILL.md` document. */
export type ParseSkillDocumentInput = {
  readonly directoryName: string;
  readonly encoded: string;
};

/** Parsed skill metadata before source identity and filesystem paths are attached. */
export type ParsedSkillDocument = {
  readonly activation: SkillCatalogEntry["activation"];
  readonly userActivation?: SkillCatalogEntry["activation"];
  readonly dependencies: SkillCatalogEntry["dependencies"];
  readonly description: string;
  readonly frontmatter: SkillCatalogEntry["frontmatter"];
  readonly name: string;
  readonly projects: SkillCatalogEntry["projects"];
};

const candidateError = (code: CatalogCandidateError["code"], message: string, field?: string) =>
  new CatalogCandidateError({
    code,
    ...(field === undefined ? {} : { field }),
    message,
  });

/** The line of SKILL.md frontmatter's first key: the one after the opening `---`. */
const frontmatterFirstLine = 2;

/**
 * Why YAML did not parse. For an agent's frontmatter, a parser error names its line in the file,
 * the text starting at `firstLine`, and says how to fix the usual cause: a long description that
 * holds `: ` without quotes.
 */
const malformedYamlMessage = (codes: YamlMappingErrorCodes, failure: YamlFailure, firstLine = 1) =>
  codes.malformed === "agent-frontmatter-invalid" &&
  failure instanceof RepeatedYamlKeyError === false
    ? `The frontmatter is not valid YAML: ${failure.message
        .replace(/:?\n[\s\S]*$/, "")
        .replace(
          /at line (\d+)/,
          (_, line: string) => `at line ${Number(line) + firstLine - 1}`,
        )}. A usual cause is a value that holds ": " without quotes: quote it, or write it as a block scalar.`
    : Yaml.failure(failure);

/**
 * Parses YAML that must hold a mapping. `firstLine` is the file line the text starts at, so a
 * repeated key names its lines in the file; Tack metadata, a block inside the frontmatter, counts
 * from its own first line.
 */
const parseYamlMapping = Effect.fnUntraced(function* (
  encoded: string,
  codes: YamlMappingErrorCodes,
  firstLine?: number,
) {
  const parsed = yield* Effect.fromResult(
    Result.mapError(Yaml.read(encoded, firstLine), (failure) =>
      candidateError(codes.malformed, malformedYamlMessage(codes, failure, firstLine)),
    ),
  );

  if (Predicate.isObject(parsed) === false) {
    return yield* candidateError(codes.root, "The YAML document root must be a mapping.");
  }

  return parsed;
});

const extractFrontmatter = (encoded: string): Effect.Effect<string, CatalogCandidateError> => {
  const lines = encoded.split(/\r?\n/);
  const opening = lines[0];

  if (opening !== "---") {
    return Effect.fail(
      candidateError("skill-frontmatter-missing", "SKILL.md must begin with YAML frontmatter."),
    );
  }

  const closing = lines.findIndex((line, index) => index > 0 && line === "---");
  if (closing === -1) {
    return Effect.fail(
      candidateError("skill-frontmatter-missing", "SKILL.md frontmatter has no closing fence."),
    );
  }

  return Effect.succeed(lines.slice(1, closing).join("\n"));
};

const decodeFrontmatter = Schema.decodeUnknownEffect(SkillFrontmatterSchema, {
  errors: "all",
  onExcessProperty: "error",
});

const decodeMetadataCarrier = Schema.decodeUnknownEffect(MetadataCarrierSchema, {
  errors: "all",
  onExcessProperty: "error",
});

const decodeTackMetadata = Schema.decodeUnknownEffect(TackMetadataSchema, {
  errors: "all",
  onExcessProperty: "error",
});

const validateMetadataActivation = (metadata: Record<string, unknown>) => {
  if (
    Predicate.hasProperty(metadata, "activation") === true &&
    metadata.activation !== "default" &&
    metadata.activation !== "opt-in"
  ) {
    return Effect.fail(
      candidateError(
        "skill-metadata-activation-invalid",
        "Tack metadata activation must be default or opt-in.",
        "activation",
      ),
    );
  }

  return Effect.succeed(undefined);
};

const validateMetadataProjects = (metadata: Record<string, unknown>) => {
  if (
    Predicate.hasProperty(metadata, "projects") === true &&
    Array.isArray(metadata.projects) === false
  ) {
    return Effect.fail(
      candidateError(
        "skill-metadata-projects-invalid",
        "Tack metadata projects must be an array of project names.",
        "projects",
      ),
    );
  }

  return Effect.succeed(undefined);
};

const dependencyInvalid = (message: string) =>
  candidateError("skill-metadata-dependency-invalid", message, "dependencies");

/**
 * Reads Tack metadata `dependencies`: a list of `source:kind:name` references, each to a skill or
 * an agent of the source its label names, and each listed once.
 */
const readMetadataDependencies = (
  metadata: Record<string, unknown>,
): Effect.Effect<SkillCatalogEntry["dependencies"], CatalogCandidateError> => {
  const listed = metadata["dependencies"];
  if (listed === undefined) return Effect.succeed([]);
  if (Array.isArray(listed) === false)
    return Effect.fail(dependencyInvalid("Tack metadata dependencies must be a list."));
  const references: ReadonlyArray<unknown> = listed;
  const dependencies = references.map((reference) =>
    typeof reference === "string"
      ? { reference, parts: resourceReferenceParts(reference, ResourceKindSchema.literals) }
      : { reference, parts: undefined },
  );
  const invalid = dependencies.find(
    ({ parts }) => parts === undefined || isSourceLabel(parts.source) === false,
  );
  if (invalid !== undefined)
    return Effect.fail(
      dependencyInvalid(
        `Dependency ${typeof invalid.reference === "string" ? invalid.reference : JSON.stringify(invalid.reference)} is not a source:kind:name reference with a source label, such as team:skill:git.`,
      ),
    );
  const targets = dependencies.flatMap(({ parts }) => {
    const kind = dependencyTargetKinds.find((candidate) => candidate === parts?.kind);
    return parts === undefined || kind === undefined ? [] : [{ ...parts, kind }];
  });
  if (targets.length < dependencies.length)
    return Effect.fail(
      candidateError(
        "skill-metadata-dependency-kind-unsupported",
        `Only ${dependencyTargetKindList} dependency kinds are supported.`,
        "dependencies",
      ),
    );
  if (new Set(references).size < references.length)
    return Effect.fail(
      candidateError(
        "skill-metadata-dependency-duplicate",
        "Tack metadata lists the same dependency more than once.",
        "dependencies",
      ),
    );
  return Effect.succeed(targets);
};

/** Parses one skill's frontmatter and nested Tack metadata without reading any other files. */
export const parseSkillDocument = Effect.fnUntraced(function* ({
  directoryName,
  encoded,
}: ParseSkillDocumentInput): Effect.fn.Return<ParsedSkillDocument, CatalogCandidateError> {
  const frontmatterEncoded = yield* extractFrontmatter(encoded);
  const parsedFrontmatter = yield* parseYamlMapping(
    frontmatterEncoded,
    {
      malformed: "skill-frontmatter-yaml-malformed",
      root: "skill-frontmatter-root-not-mapping",
    },
    frontmatterFirstLine,
  );
  const frontmatter = yield* decodeFrontmatter(parsedFrontmatter).pipe(
    Effect.mapError((cause) => candidateError("skill-frontmatter-schema-invalid", cause.message)),
  );

  if (frontmatter.name !== directoryName) {
    return yield* candidateError(
      "skill-name-mismatch",
      "The SKILL.md name must match its directory basename.",
      "name",
    );
  }

  const metadata = yield* parseResourceMetadata(frontmatter, "skill");

  return {
    ...metadata,
    description: frontmatter.description,
    frontmatter,
    name: frontmatter.name,
  };
});

/**
 * Parses the shared metadata carrier used by skills, agents and hooks. An activation the
 * metadata does not set is the default of the resource's kind.
 */
export const parseResourceMetadata = Effect.fnUntraced(function* (
  frontmatter: Record<string, unknown>,
  kind: ActivationKind,
) {
  let tackMetadata: typeof TackMetadataSchema.Type | undefined;
  let dependencies: SkillCatalogEntry["dependencies"] = [];
  if (Predicate.hasProperty(frontmatter, "metadata") === true) {
    const rawMetadata = frontmatter.metadata;
    if (Predicate.isObject(rawMetadata) === false) {
      return yield* candidateError(
        "skill-metadata-not-mapping",
        "The frontmatter's `metadata` must be a mapping.",
        "metadata",
      );
    }

    if (
      Predicate.hasProperty(rawMetadata, "tack") === true &&
      typeof rawMetadata.tack !== "string"
    ) {
      return yield* candidateError(
        "skill-metadata-not-string",
        "The frontmatter's `metadata.tack` must be a string.",
        "metadata.tack",
      );
    }

    const metadata = yield* decodeMetadataCarrier(rawMetadata).pipe(
      Effect.mapError((cause) =>
        candidateError("skill-metadata-schema-invalid", cause.message, "metadata"),
      ),
    );

    if (metadata.tack !== undefined) {
      const parsedTackMetadata = yield* parseYamlMapping(metadata.tack, {
        malformed: "skill-metadata-yaml-malformed",
        root: "skill-metadata-root-not-mapping",
      });

      yield* validateMetadataActivation(parsedTackMetadata);
      yield* validateMetadataProjects(parsedTackMetadata);
      dependencies = yield* readMetadataDependencies(parsedTackMetadata);

      if (checkDeclarationVersion(parsedTackMetadata, [resourceMetadataVersion]) === false) {
        return yield* candidateError(
          "skill-metadata-version-unsupported",
          "The Tack metadata version is not supported.",
          "version",
        );
      }

      tackMetadata = yield* decodeTackMetadata(parsedTackMetadata).pipe(
        Effect.mapError((cause) => candidateError("skill-metadata-schema-invalid", cause.message)),
      );
    }
  }

  return {
    activation: tackMetadata?.activation ?? resourceKinds[kind].defaultActivation,
    ...(tackMetadata?.["user-activation"] === undefined
      ? {}
      : { userActivation: tackMetadata["user-activation"] }),
    dependencies,
    projects: tackMetadata?.projects ?? [],
  };
});

/**
 * The frontmatter an agent needs: the name and description every harness that reads it requires.
 * A description past the limit of a skill's is a warning of its source, never a refusal: the
 * catalog keeps the agent. Every other key belongs to the harness that reads the file and passes
 * through unvalidated.
 */
const AgentFrontmatterSchema = Schema.StructWithRest(
  Schema.Struct({
    name: Schema.String,
    description: Schema.String.check(Schema.isPattern(/\S/u)),
    metadata: Schema.optionalKey(Schema.Unknown),
  }),
  [Schema.Record(Schema.String, Schema.Unknown)],
);

const decodeAgentFrontmatter = Schema.decodeUnknownEffect(AgentFrontmatterSchema, {
  errors: "all",
});

const formatAgentFrontmatterIssues = SchemaIssue.makeFormatterStandardSchemaV1();

/**
 * The first way an agent's frontmatter fails its schema, with the key it concerns as the field:
 * a missing `name`, or a `description` that is empty.
 */
const agentFrontmatterError = (issue: SchemaIssue.Issue, frontmatter: object) => {
  const [first] = formatAgentFrontmatterIssues(issue).issues;
  // Coverage skip: a failed decode reports an issue, at a key of the frontmatter's top level.
  /* v8 ignore next -- @preserve */
  const segment = first?.path?.[0] ?? "";
  // Coverage skip: Standard Schema allows a `{ key }` segment; Effect's formatter emits keys.
  /* v8 ignore next -- @preserve */
  const field = String(typeof segment === "object" ? segment.key : segment);
  // YAML reads a name of digits as a number, which no quoting in the message would show.
  const digits =
    field === "name" &&
    Predicate.hasProperty(frontmatter, "name") &&
    Predicate.isNumber(frontmatter.name)
      ? " Quote a name made of digits."
      : "";
  return candidateError(
    "agent-frontmatter-invalid",
    `An agent's frontmatter needs a name and a non-empty description. ${field}: ${first?.message}${digits}`,
    field,
  );
};

/** The same failure under the code of the kind that met it: its message and field stay. */
const recodedAs = (code: CatalogCandidateError["code"]) => (error: CatalogCandidateError) =>
  candidateError(code, error.message, error.field);

/** The inputs needed to parse one agent file. */
type ParseAgentDocumentInput = {
  /** The filename without `.md`: the agent's identity, which its `name` must repeat. */
  readonly fileStem: string;
  readonly encoded: string;
};

/**
 * Parses an agent: frontmatter that opens the file, a `name` equal to the filename and
 * a description, as the harnesses that read these files require, then the shared Tack metadata.
 */
export const parseAgentDocument = Effect.fnUntraced(function* ({
  fileStem,
  encoded,
}: ParseAgentDocumentInput) {
  const frontmatterEncoded = yield* extractFrontmatter(encoded).pipe(
    Effect.mapError(() =>
      candidateError(
        "agent-frontmatter-missing",
        "An agent file must begin with YAML frontmatter between two --- lines.",
      ),
    ),
  );
  const parsed = yield* parseYamlMapping(
    frontmatterEncoded,
    { malformed: "agent-frontmatter-invalid", root: "agent-frontmatter-invalid" },
    frontmatterFirstLine,
  );
  const frontmatter = yield* decodeAgentFrontmatter(parsed).pipe(
    Effect.mapError((error) => agentFrontmatterError(error.issue, parsed)),
  );
  if (frontmatter.name !== fileStem) {
    // A name Tack refuses as a filename leaves one fix: the name the file has.
    const rename = Schema.is(SkillNameSchema)(frontmatter.name)
      ? `rename the file to ${frontmatter.name}.md or `
      : "";
    return yield* candidateError(
      "agent-name-mismatch",
      `The agent name must match its filename: ${rename}set name: ${fileStem}.`,
      "name",
    );
  }
  const metadata = yield* parseResourceMetadata(frontmatter, "agent").pipe(
    Effect.mapError(recodedAs("agent-metadata-invalid")),
  );
  return {
    ...metadata,
    description: frontmatter.description,
    frontmatter,
    name: frontmatter.name,
  };
});

/**
 * The keys of a hook file: Claude Code's plugin hooks format, a description and the `hooks` object,
 * plus Tack metadata. Only `hooks` reaches a harness, so no other key is accepted.
 */
const HookFileSchema = Schema.Struct({
  description: Schema.String.check(Schema.isPattern(/\S/u)),
  hooks: HookEventsSchema,
  metadata: Schema.optionalKey(Schema.Unknown),
});

const decodeHookFile = Schema.decodeUnknownEffect(HookFileSchema, { onExcessProperty: "error" });

/** The error of a file that is no hook file, with what is wrong in it. */
const hookFileError = ({ message }: { readonly message: string }) =>
  candidateError(
    "hook-file-invalid",
    `A hook file is a JSON object with a non-empty description and a hooks object of event names, each with a list of matcher groups, and no other key but metadata. ${message}`,
  );

/**
 * Parses a hook: a JSON object with a non-empty `description` and a `hooks` object whose every
 * event holds matcher groups, then the shared Tack metadata. Event names, matchers and handlers
 * pass through unvalidated: they belong to the harness. A hook without metadata is opt-in.
 */
export const parseHookDocument = Effect.fnUntraced(function* (encoded: string) {
  const parsed = yield* Effect.try({
    try: () => parseExactJson(encoded),
    catch: () => hookFileError({ message: "It is not valid JSON." }),
  });
  // The catalog and the state hold plain numbers, so one that JavaScript rounds would reach the
  // harness with another value than its author wrote. A -0 reaches it as 0, the same value.
  const raw = rawNumbersIn(parsed).find(({ text }) => isNegativeZero(text) === false);
  if (raw !== undefined)
    return yield* candidateError(
      "hook-file-invalid",
      `Tack cannot keep the number ${raw.text} at ${raw.path} without changing its value. Use a number JavaScript can hold.`,
    );
  // Every number left is one a plain parse holds.
  const file = yield* decodeHookFile(JSON.parse(encoded)).pipe(Effect.mapError(hookFileError));
  // A group the harness would rewrite would no longer be the one Tack wrote, so it is refused here.
  const unkept = unkeptHookPart(file.hooks);
  if (unkept !== undefined)
    return yield* candidateError(
      "hook-file-invalid",
      `A hook's matcher groups must keep the shape Claude Code writes back: ${unkept}.`,
      "hooks",
    );
  const metadata = yield* parseResourceMetadata(file, "hook").pipe(
    Effect.mapError(recodedAs("hook-metadata-invalid")),
  );
  return { ...metadata, description: file.description, hooks: file.hooks };
});
