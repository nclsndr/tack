import { join } from "node:path";
import { resolveReaderSettings } from "./config.ts";
import { loadCorpusReport, type CorpusLoadOptions } from "./source.ts";
import type { ReaderDocument, ReaderSettings } from "./types.ts";

/** The complete reader settings a docs entry resolves to, with each part's settings given. */
export function readerSettingsFor(
  directory: string,
  settings: Partial<Record<"navigation" | "layouts" | "components" | "metadata", unknown>> & {
    content: unknown;
  },
): Promise<ReaderSettings> {
  return resolveReaderSettings(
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

/** The resource a test's documents belong to: the source at the settings' root, named `docs`. */
export const testResource = (settings: ReaderSettings) => ({
  sourceRegistrationId: "source",
  name: "docs",
  sourcePath: settings.sourceRoot,
});

/**
 * Loads every selected document, or rejects with the first document's original error. The documents
 * belong to `testResource`, and their paths are relative to the source root, unless `options`
 * says otherwise.
 */
export async function loadDocuments(
  settings: ReaderSettings,
  options: Partial<CorpusLoadOptions> = {},
): Promise<ReaderDocument[]> {
  const report = await loadCorpusReport(settings, {
    relativeRoot: settings.sourceRoot,
    resource: testResource(settings),
    ...options,
  });
  const [first] = report.failures;
  if (first !== undefined) throw first.cause;
  return report.documents;
}
