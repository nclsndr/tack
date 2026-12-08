import { join } from "node:path";
import { resolveReaderConfig } from "./config.ts";
import { loadCorpusReport, type CorpusLoadOptions } from "./source.ts";
import type { ReaderConfig, ReaderDocument } from "./types.ts";

/** The complete reader contract a docs entry resolves to, with each part's settings given. */
export function readerConfigFor(
  directory: string,
  settings: Partial<Record<"navigation" | "layouts" | "components" | "metadata", unknown>> & {
    content: unknown;
  },
): Promise<ReaderConfig> {
  return resolveReaderConfig(
    directory,
    {
      navigation: {},
      layouts: {},
      components: {},
      metadata: { preset: "working-docs" },
      ...settings,
    },
    join(directory, "tack.yaml"),
  );
}

/** The resource a test's documents belong to: the source at the config's root, named `docs`. */
export const testResource = (config: ReaderConfig) => ({
  sourceRegistrationId: "source",
  name: "docs",
  sourcePath: config.worktree,
});

/**
 * Loads every selected document, or rejects with the first document's original error. The documents
 * belong to `testResource`, and their paths are relative to the config's root, unless `options`
 * says otherwise.
 */
export async function loadDocuments(
  config: ReaderConfig,
  options: Partial<CorpusLoadOptions> = {},
): Promise<ReaderDocument[]> {
  const report = await loadCorpusReport(config, {
    relativeRoot: config.worktree,
    resource: testResource(config),
    ...options,
  });
  const [first] = report.failures;
  if (first !== undefined) throw first.cause;
  return report.documents;
}
