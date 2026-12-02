import { realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { Result, Schema } from "effect";
import {
  defaultReaderConfig,
  readReaderYaml,
  ReaderConfigurationError,
  resolveReaderConfig,
} from "./config.ts";
import type { ReaderResource } from "./types.ts";

const names = Schema.Array(Schema.String);
/** Settings that complete the defaults; every object is strict, and every problem is reported. */
const decodePartialConfig = Schema.decodeUnknownResult(
  Schema.Struct({
    version: Schema.optional(Schema.Literal(1)),
    content: Schema.optional(
      Schema.Array(
        Schema.Struct({
          root: Schema.String,
          include: Schema.optional(names),
          exclude: Schema.optional(names),
        }),
      ),
    ),
    navigation: Schema.optional(
      Schema.Struct({
        preset: Schema.optional(Schema.Literal("folders")),
        module: Schema.optional(Schema.String),
        archive: Schema.optional(names),
      }),
    ),
    layouts: Schema.optional(
      Schema.Struct({
        preset: Schema.optional(Schema.Literal("reader")),
        module: Schema.optional(Schema.String),
      }),
    ),
    components: Schema.optional(
      Schema.Struct({
        preset: Schema.optional(Schema.Literal("standard")),
        module: Schema.optional(Schema.String),
      }),
    ),
    metadata: Schema.optional(
      Schema.Struct({
        preset: Schema.optional(Schema.Literal("working-docs")),
        types: Schema.optional(names),
        statuses: Schema.optional(names),
        tags: Schema.optional(names),
      }),
    ),
  }),
  { errors: "all", onExcessProperty: "error" },
);

const decodeSourceDeclaration = Schema.decodeUnknownResult(
  Schema.Struct({ version: Schema.Literal(1), docs: Schema.Array(Schema.Unknown) }),
  { errors: "all" },
);
const decodeDocsDeclaration = Schema.decodeUnknownResult(
  Schema.Struct({ name: Schema.String, reader: Schema.optional(Schema.Unknown) }),
);
const decodeYamlLink = Schema.decodeUnknownResult(
  Schema.String.check(
    Schema.isMinLength(1),
    Schema.makeFilter((value) =>
      isAbsolute(value) === false &&
      value.includes("\\") === false &&
      value.split("/").every((part) => part.length > 0 && part !== ".." && part !== ".") &&
      /\.ya?ml$/.test(value)
        ? []
        : ["Reader links must be source-relative .yaml or .yml paths without traversal."],
    ),
  ),
  { errors: "all" },
);

async function sourcePath(source: string, path: string) {
  const absolute = resolve(source, path);
  const actual = await realpath(absolute);
  const difference = relative(source, actual);
  if (
    difference === ".." ||
    difference.startsWith(`..${sep}`) === true ||
    isAbsolute(difference) === true
  ) {
    throw new ReaderConfigurationError(`${path} resolves outside the registered source checkout.`);
  }
  return actual;
}

/** The docs entries of a declaration, each with its name and reader settings. */
function docsEntries(value: unknown, path: string) {
  const declaration = decodeSourceDeclaration(value);
  if (Result.isFailure(declaration) === true) {
    throw new ReaderConfigurationError(`${path}: ${declaration.failure.message}`);
  }
  return declaration.success.docs.flatMap((item) => {
    const parsed = decodeDocsDeclaration(item);
    return Result.isSuccess(parsed) === true ? [parsed.success] : [];
  });
}

async function readSettings(resource: ReaderResource, source: string) {
  const reference = resource.readerConfig;
  if (reference === undefined) return undefined;
  // Check the declared extension before resolving symlinks as well as the final target.
  if (/\.ya?ml$/.test(reference.path) === false) {
    throw new ReaderConfigurationError(
      `${reference.path}: reader configuration must use a .yaml or .yml file.`,
    );
  }
  const path = await sourcePath(source, reference.path);
  const value = await readReaderYaml(path);
  if (reference.kind === "file") return { value, path };
  const entry = docsEntries(value, path).find((item) => item.name === resource.name);
  if (entry === undefined) {
    throw new ReaderConfigurationError(
      `${path}: docs resource ${resource.name} is no longer declared.`,
    );
  }
  if (entry.reader === undefined) return undefined;
  if (typeof entry.reader !== "string") return { value: entry.reader, path };
  const link = decodeYamlLink(entry.reader);
  if (Result.isFailure(link) === true) {
    throw new ReaderConfigurationError(`${path}: ${link.failure.message}`);
  }
  const linked = await sourcePath(source, link.success);
  return { value: await readReaderYaml(linked), path: linked };
}

/** Resolves inline or linked YAML settings with defaults for one docs resource. */
export async function loadResourceConfig(
  resource: ReaderResource,
  source: string,
  directory: string,
) {
  const defaults = defaultReaderConfig(source, directory);
  const settings = await readSettings(resource, source);
  if (settings === undefined) return { config: defaults, validateMetadata: false };
  const parsed = decodePartialConfig(settings.value);
  if (Result.isFailure(parsed) === true) {
    throw new ReaderConfigurationError(`${settings.path}: ${parsed.failure.message}`);
  }
  const custom = parsed.success;
  const customize = <Preset extends string>(
    entry: { preset?: Preset | undefined; module?: string | undefined } | undefined,
    preset: Preset,
  ) => (entry?.module === undefined ? { ...entry, preset: entry?.preset ?? preset } : entry);
  const config = await resolveReaderConfig(
    source,
    {
      version: 1,
      content:
        custom.content?.map((entry) => ({
          ...entry,
          include: entry.include ?? defaults.content.flatMap((item) => item.include),
          exclude: entry.exclude ?? [],
        })) ?? defaults.content,
      navigation: customize(custom.navigation, "folders"),
      layouts: customize(custom.layouts, "reader"),
      components: customize(custom.components, "standard"),
      metadata: {
        ...custom.metadata,
        types: custom.metadata?.types ?? defaults.metadata.types,
        statuses: custom.metadata?.statuses ?? defaults.metadata.statuses,
        tags: custom.metadata?.tags ?? defaults.metadata.tags,
      },
    },
    settings.path,
  );
  return {
    config,
    validateMetadata:
      custom.metadata?.preset !== undefined ||
      custom.metadata?.types !== undefined ||
      custom.metadata?.statuses !== undefined,
  };
}
