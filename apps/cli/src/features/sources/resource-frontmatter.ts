import { RepeatedYamlKeyError, Yaml, type YamlFailure } from "../../domain/runtime-neutral.ts";
import { andList } from "../../domain/word-lists.ts";
import { Effect, Predicate, Result, Schema, SchemaIssue } from "effect";
import { checkDeclarationVersion } from "./declaration-file.ts";
import {
  SkillFrontmatterSchema,
  SkillNameSchema,
  MetadataCarrierSchema,
  CatalogQuarantineReasonSchema,
  TackMetadataSchema,
  resourceMetadataVersion,
  type SkillCatalogEntry,
} from "../../domain/sources/catalog-schema.ts";
import { dependencyTargetKinds } from "../../domain/resources/kinds.ts";

/** The kinds a dependency can name, as a sentence lists them: `skill, command, and agent`. */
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

/** A stable parse failure for one discovered resource candidate: a skill, a command or an agent. */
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

const validateMetadataDependencies = (metadata: Record<string, unknown>) => {
  if (
    Predicate.hasProperty(metadata, "dependencies") === true &&
    Array.isArray(metadata["dependencies"]) === false
  ) {
    return Effect.fail(
      candidateError(
        "skill-metadata-dependency-invalid",
        "Tack metadata dependencies must be an array.",
        "dependencies",
      ),
    );
  }

  if (Array.isArray(metadata["dependencies"])) {
    for (const dependency of metadata["dependencies"]) {
      if (Predicate.isObject(dependency) === false) {
        return Effect.fail(
          candidateError(
            "skill-metadata-dependency-invalid",
            "Each Tack dependency must be a mapping.",
            "dependencies",
          ),
        );
      }

      if (Predicate.hasProperty(dependency, "optional") === true) {
        return Effect.fail(
          candidateError(
            "skill-metadata-dependency-invalid",
            "Dependency edges no longer take `optional`: remove it, or remove the edge.",
            "dependencies.optional",
          ),
        );
      }

      if (
        Predicate.hasProperty(dependency, "kind") === true &&
        dependencyTargetKinds.some((kind) => kind === dependency.kind) === false
      ) {
        return Effect.fail(
          candidateError(
            "skill-metadata-dependency-kind-unsupported",
            `Only ${dependencyTargetKindList} dependency kinds are supported.`,
            "dependencies.kind",
          ),
        );
      }
    }
  }

  return Effect.succeed(undefined);
};

const duplicateDependency = (
  dependencies: ReadonlyArray<{
    readonly source?: string;
    readonly kind: string;
    readonly name: string;
  }>,
) => {
  const addresses = new Set<string>();

  for (const dependency of dependencies) {
    const address = `${dependency.source ?? ""}\u0000${dependency.kind}\u0000${dependency.name}`;
    if (addresses.has(address)) {
      return true;
    }
    addresses.add(address);
  }

  return false;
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

  const metadata = yield* parseResourceMetadata(frontmatter);

  return {
    ...metadata,
    description: frontmatter.description,
    frontmatter,
    name: frontmatter.name,
  };
});

/** Parses the shared metadata carrier used by skills, commands and agents. */
export const parseResourceMetadata = Effect.fnUntraced(function* (
  frontmatter: Record<string, unknown>,
) {
  let tackMetadata: typeof TackMetadataSchema.Type | undefined;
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
      yield* validateMetadataDependencies(parsedTackMetadata);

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

      if (duplicateDependency(tackMetadata.dependencies ?? [])) {
        return yield* candidateError(
          "skill-metadata-dependency-duplicate",
          "Tack metadata declares the same dependency address more than once.",
          "dependencies",
        );
      }
    }
  }

  return {
    activation: tackMetadata?.activation ?? "default",
    ...(tackMetadata?.["user-activation"] === undefined
      ? {}
      : { userActivation: tackMetadata["user-activation"] }),
    dependencies: tackMetadata?.dependencies ?? [],
    projects: tackMetadata?.projects ?? [],
  };
});

/**
 * The frontmatter an agent needs: the name and description every harness that reads it requires.
 * Every other key belongs to the harness that reads the file and passes through unvalidated.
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
  const metadata = yield* parseResourceMetadata(frontmatter).pipe(
    Effect.mapError(recodedAs("agent-metadata-invalid")),
  );
  return {
    ...metadata,
    description: frontmatter.description,
    frontmatter,
    name: frontmatter.name,
  };
});

/** Reads optional command frontmatter without requiring skill-specific fields. */
export const parseCommandDocument = Effect.fnUntraced(function* (encoded: string) {
  const frontmatter =
    encoded.split(/\r?\n/)[0] === "---"
      ? yield* extractFrontmatter(encoded).pipe(
          Effect.flatMap((yaml) =>
            parseYamlMapping(
              yaml,
              {
                malformed: "skill-frontmatter-yaml-malformed",
                root: "skill-frontmatter-root-not-mapping",
              },
              frontmatterFirstLine,
            ),
          ),
          Effect.mapError(recodedAs("command-frontmatter-invalid")),
        )
      : {};
  const metadata = yield* parseResourceMetadata(frontmatter).pipe(
    Effect.mapError(recodedAs("command-metadata-invalid")),
  );
  return { ...metadata, frontmatter };
});
