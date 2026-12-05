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

/** Loads every selected document, or rejects with the first document's original error. */
export async function loadDocuments(
  config: ReaderConfig,
  options: CorpusLoadOptions = {},
): Promise<ReaderDocument[]> {
  const report = await loadCorpusReport(config, options);
  const [first] = report.failures;
  if (first !== undefined) throw first.cause;
  return report.documents;
}
