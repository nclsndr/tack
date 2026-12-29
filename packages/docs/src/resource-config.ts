import { realpath } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { Result, Schema } from "effect";
import {
  defaultReaderSettings,
  inside,
  outsideSource,
  readReaderYaml,
  ReaderConfigurationError,
  resolveReaderSettings,
  yamlOnly,
  type InvalidReaderSettings,
} from "./config.ts";
import { errorText } from "./error-text.ts";
import { allInOrder, checkSourceModule } from "./import-check.ts";
import type { ReaderResource, ReaderSettings } from "./types.ts";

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
  const actual = await realpath(resolve(source, path)).catch(() => {
    throw new ReaderConfigurationError(
      `Reader settings file ${path} does not exist or cannot be read.`,
    );
  });
  if (inside(source, actual) === false) throw new ReaderConfigurationError(outsideSource(path));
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
    throw new ReaderConfigurationError(yamlOnly(reference.path));
  }
  const path = await sourcePath(source, reference.path);
  const entry = docsEntries(await readReaderYaml(path), path).find(
    (item) => item.name === resource.name,
  );
  if (entry === undefined) {
    throw new ReaderConfigurationError(
      `${path}: docs resource ${resource.name} is no longer declared.`,
    );
  }
  if (entry.reader === undefined) return undefined;
  if (typeof entry.reader !== "string") return { value: entry.reader, path, parentKey: "reader" };
  const link = decodeYamlLink(entry.reader);
  if (Result.isFailure(link) === true) {
    throw new ReaderConfigurationError(`${path}: ${link.failure.message}`);
  }
  const linked = await sourcePath(source, link.success);
  return { value: await readReaderYaml(linked), path: linked, parentKey: "" };
}

/** Resolves inline or linked YAML settings with defaults for one docs resource. */
async function loadResourceSettings(resource: ReaderResource, source: string, directory: string) {
  const defaults = defaultReaderSettings(source, directory);
  const declared = await readSettings(resource, source);
  return declared === undefined
    ? defaults
    : resolveReaderSettings(defaults, declared.value, declared.path, declared.parentKey);
}

/**
 * Resolves the folders and the reader settings of one docs resource, or throws the reason the
 * reader refuses it. Every rule about settings is met here, the source modules they name included,
 * so the reader, search and `tack source check` accept and refuse the same ones.
 */
export async function resolveReaderResource(
  resource: ReaderResource,
): Promise<{ readonly resource: ReaderResource; readonly settings: ReaderSettings }> {
  const sourceRoot = await realpath(resource.sourcePath);
  const directoryPath = await realpath(resource.directoryPath);
  if (inside(sourceRoot, directoryPath) === false) {
    throw new ReaderConfigurationError(outsideSource(`${resource.name}: docs directory`));
  }
  const settings = await loadResourceSettings(resource, sourceRoot, directoryPath);
  const outsideResource = (setting: string) =>
    `${resource.name}: reader settings ${setting} must stay inside the docs resource ${directoryPath}.`;
  if (settings.content.some((entry) => inside(directoryPath, entry.root) === false)) {
    throw new ReaderConfigurationError(outsideResource("content"));
  }
  if (
    settings.navigation.archive?.some((folder) => inside(directoryPath, folder) === false) === true
  ) {
    throw new ReaderConfigurationError(outsideResource("archive folders"));
  }
  // One module may supply more than one of them.
  const modules = [settings.navigation, settings.layouts, settings.components].flatMap(
    ({ module }) => (module === undefined ? [] : [module]),
  );
  await allInOrder([...new Set(modules)].map((module) => checkSourceModule(module, sourceRoot)));
  return { resource: { ...resource, sourcePath: sourceRoot, directoryPath }, settings };
}

/** Why the reader refuses a resource, in the words every command shows, and the settings to fix. */
export type ResourceRefusal = {
  readonly message: string;
  readonly invalidSettings?: InvalidReaderSettings;
};

/** The refusal a failed load of a resource reports. */
export const resourceRefusal = (error: unknown): ResourceRefusal => ({
  message: errorText(error),
  ...(error instanceof ReaderConfigurationError && error.invalidSettings !== undefined
    ? { invalidSettings: error.invalidSettings }
    : {}),
});
