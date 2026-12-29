import { lstat, readFile, realpath, stat } from "node:fs/promises";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { patternCheck } from "@tackup/definitions";
import { Result, Schema, SchemaIssue } from "effect";
import type { ReaderSettings } from "./types.ts";
import { parseYaml, RepeatedYamlKeyError } from "./yaml.ts";

const filled = Schema.String.check(Schema.isMinLength(1));
const names = Schema.mutable(Schema.Array(Schema.Trim.check(Schema.isMinLength(1))));
const someNames = names.check(Schema.isMinLength(1));
const patterns = (list: "include" | "exclude") =>
  Schema.mutable(Schema.Array(Schema.Trim.check(patternCheck(list))));
const sourceModule = Schema.Struct({ module: Schema.optional(filled) });
const metadata = Schema.Struct({
  preset: Schema.optional(Schema.Literal("working-docs")),
  types: Schema.optional(names),
  statuses: Schema.optional(names),
}).check(
  Schema.makeFilter((value) =>
    value.preset !== undefined || (value.types !== undefined && value.statuses !== undefined)
      ? []
      : ["Select a metadata preset or explicitly declare types and statuses"],
  ),
);
const navigation = Schema.Struct({
  module: Schema.optional(filled),
  archive: Schema.optional(someNames),
});
/** Every object of the contract is strict, and every problem is reported at once. */
const decodeSettings = Schema.decodeUnknownResult(
  Schema.Struct({
    content: Schema.mutable(
      Schema.Array(
        Schema.Struct({
          root: filled,
          include: patterns("include").check(Schema.isMinLength(1)),
          exclude: patterns("exclude"),
        }),
      ),
    ).check(Schema.isMinLength(1)),
    navigation,
    layouts: sourceModule,
    components: sourceModule,
    metadata,
  }),
  { errors: "all", onExcessProperty: "error" },
);
const settingIssues = SchemaIssue.makeFormatterStandardSchemaV1();

const workingDocs = {
  types: ["walkthrough", "explanation", "reference", "decision", "spec", "note"],
  statuses: ["draft", "review", "accepted", "active", "complete", "superseded"],
};

/** Reader settings that fail validation: the file that holds them and each key as written there. */
export type InvalidReaderSettings = {
  readonly file: string;
  readonly keys: ReadonlyArray<string>;
};

/** A repository must fix configuration before a reader session can start. */
export class ReaderConfigurationError extends Error {
  override name = "ReaderConfigurationError";

  /**
   * Present only when the settings themselves fail validation, so the fix is an edit of these
   * keys; absent when valid settings name a path that does not work.
   */
  readonly invalidSettings: InvalidReaderSettings | undefined;

  constructor(message: string, invalidSettings?: InvalidReaderSettings) {
    super(message);
    this.invalidSettings = invalidSettings;
  }
}

/**
 * The problems of a settings decode, each with the dotted key it is about, relative to the settings
 * object that was decoded.
 */
export const settingProblems = (issue: SchemaIssue.Issue) =>
  settingIssues(issue).issues.map((problem) => ({
    key: (problem.path ?? [])
      .map((segment) =>
        // Coverage skip: Standard Schema allows a `{ key }` segment; Effect's formatter emits keys.
        /* v8 ignore next -- @preserve */
        String(typeof segment === "object" ? segment.key : segment),
      )
      .join("."),
    message: problem.message,
  }));

/** The invalid settings of one file: each key once, written as the file spells it. */
export const invalidSettingsOf = (
  file: string,
  keyPrefix: string,
  problems: ReadonlyArray<{ readonly key: string }>,
): InvalidReaderSettings => ({
  file,
  keys: [...new Set(problems.map(({ key }) => `${keyPrefix}${key}`))],
});

/** The one wording for a path that leaves the registered source its docs resource belongs to. */
export const outsideSource = (subject: string) =>
  `${subject} resolves outside the registered source.`;

function inside(root: string, path: string) {
  const difference = relative(root, path);
  return (
    difference !== ".." &&
    difference.startsWith("../") === false &&
    isAbsolute(difference) === false
  );
}

function absent(error: unknown) {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

/**
 * Resolves a path that may not exist yet below its nearest existing ancestor, so a later-created
 * directory is still checked against the source boundary. Returns undefined when the path itself
 * exists, a dangling link, or a non-directory ancestor must be reported instead.
 */
async function absentLocation(
  absolute: string,
): Promise<{ ancestor: string; location: string } | undefined> {
  try {
    await lstat(absolute);
    return undefined;
  } catch (error) {
    if (absent(error) === false) return undefined;
  }
  const parent = dirname(absolute);
  if (parent === absolute) return undefined;
  try {
    const actual = await realpath(parent);
    return (await stat(actual)).isDirectory() === true
      ? { ancestor: actual, location: join(actual, relative(parent, absolute)) }
      : undefined;
  } catch (error) {
    if (absent(error) === false) return undefined;
    const outer = await absentLocation(parent);
    return outer === undefined
      ? undefined
      : { ancestor: outer.ancestor, location: join(outer.location, relative(parent, absolute)) };
  }
}

/**
 * Resolves one declared location inside the source root. An `optional` directory that does not
 * exist yet resolves to where it will appear; a path that exists but has the wrong kind, a dangling
 * link, an unreadable path and any escape from the source still fail.
 */
async function declaredPath(
  sourceRoot: string,
  path: string,
  directory: boolean,
  optional = false,
) {
  const absolute = resolve(sourceRoot, path);
  if (inside(sourceRoot, absolute) === false) {
    throw new ReaderConfigurationError(outsideSource(`Reader path ${path}`));
  }
  try {
    const actual = await realpath(absolute);
    if (inside(sourceRoot, actual) === false) {
      throw new ReaderConfigurationError(outsideSource(`Reader path ${path}`));
    }
    const status = await stat(actual);
    if (directory === true ? status.isDirectory() === false : status.isFile() === false) {
      throw new ReaderConfigurationError(
        `Reader path ${path} must be a ${directory === true ? "directory" : "file"}.`,
      );
    }
    return actual;
  } catch (error) {
    if (error instanceof ReaderConfigurationError) throw error;
    if (optional === true && absent(error) === true) {
      const pending = await absentLocation(absolute);
      if (pending !== undefined) {
        if (inside(sourceRoot, pending.ancestor) === false) {
          throw new ReaderConfigurationError(outsideSource(`Reader path ${path}`));
        }
        return pending.location;
      }
    }
    throw new ReaderConfigurationError(
      `Reader path ${path} does not exist or cannot be read. Declare an existing ${directory === true ? "content directory" : "source module"}.`,
    );
  }
}

/** The one wording for reader settings named in a file that is not YAML. */
export const yamlOnly = (path: string) => `${path}: reader settings must use a .yaml or .yml file.`;

/** Reads the YAML file of reader settings; a file with another extension is refused. */
export async function readReaderYaml(settingsPath: string): Promise<unknown> {
  if ([".yaml", ".yml"].includes(extname(settingsPath)) === false) {
    throw new ReaderConfigurationError(yamlOnly(settingsPath));
  }
  let source: string;
  try {
    source = await readFile(settingsPath, "utf8");
  } catch {
    throw new ReaderConfigurationError(`${settingsPath} is required and must be readable.`);
  }
  try {
    return parseYaml(source);
  } catch (error) {
    throw new ReaderConfigurationError(
      error instanceof RepeatedYamlKeyError
        ? `${settingsPath}: ${error.message}`
        : `${settingsPath} must contain valid YAML.`,
    );
  }
}

/** Validates settings and resolves all declared locations against the owning source. */
export async function resolveReaderSettings(
  sourceRoot: string,
  input: unknown,
  settingsPath: string,
  /** What precedes a settings key in `settingsPath`: `reader.` when the settings sit inline there. */
  keyPrefix = "",
): Promise<ReaderSettings> {
  const root = await realpath(resolve(sourceRoot));
  const parsed = decodeSettings(input);
  if (Result.isFailure(parsed) === true) {
    const problems = settingProblems(parsed.failure.issue);
    throw new ReaderConfigurationError(
      `${settingsPath}: ${problems.map(({ key, message }) => `${key}: ${message}`).join("; ")}`,
      invalidSettingsOf(settingsPath, keyPrefix, problems),
    );
  }
  const value = parsed.success;
  const resolveSourceModule = async (entry: { module?: string | undefined }) =>
    entry.module === undefined ? {} : { module: await declaredPath(root, entry.module, false) };
  return {
    sourceRoot: root,
    settingsPath,
    content: await Promise.all(
      value.content.map(async (entry) => ({
        ...entry,
        root: await declaredPath(root, entry.root, true, true),
      })),
    ),
    navigation: {
      ...(await resolveSourceModule(value.navigation)),
      ...(value.navigation.archive === undefined
        ? {}
        : {
            archive: await Promise.all(
              value.navigation.archive.map((folder) => declaredPath(root, folder, true, true)),
            ),
          }),
    },
    layouts: await resolveSourceModule(value.layouts),
    components: await resolveSourceModule(value.components),
    metadata: {
      ...(value.metadata.preset === undefined ? {} : { preset: value.metadata.preset }),
      types: [
        ...new Set([
          ...(value.metadata.preset === undefined ? [] : workingDocs.types),
          ...(value.metadata.types ?? []),
        ]),
      ],
      statuses: [
        ...new Set([
          ...(value.metadata.preset === undefined ? [] : workingDocs.statuses),
          ...(value.metadata.statuses ?? []),
        ]),
      ],
    },
  };
}

/** Supplies ordinary Markdown defaults for one registered docs directory. */
export function defaultReaderSettings(sourceRoot: string, directory: string): ReaderSettings {
  return {
    sourceRoot,
    settingsPath: `${directory}/(reader defaults)`,
    content: [{ root: directory, include: ["*.md", "*.mdx", "**/*.md", "**/*.mdx"], exclude: [] }],
    navigation: {},
    layouts: {},
    components: {},
    metadata: { preset: "working-docs", ...workingDocs },
  };
}
