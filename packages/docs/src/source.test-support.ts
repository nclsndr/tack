import { join } from "node:path";
import { defaultReaderSettings, resolveReaderSettings } from "./config.ts";
import { loadCorpusReport, servedFacts, type CorpusLoadOptions } from "./source.ts";
import type { ReaderPage, ReaderSettings } from "./types.ts";

/**
 * The served facts of a page a test built or loaded without a loader, computed from its text as
 * an analysis computes them: for a boot, stamps or icons the test makes by hand.
 */
export const servedFactsOf = (page: Pick<ReaderPage, "path" | "source">) =>
  servedFacts(page.path, page.source);

/** A page's findings, for a boot a test makes by hand. */
export const checksOf = (page: Pick<ReaderPage, "path" | "source">) => servedFactsOf(page).checks;

/** The reader settings a docs entry resolves to, declared inline in its source's `tack.yaml`. */
export const readerSettingsFor = (
  directory: string,
  settings: Partial<Record<"content" | "navigation" | "layouts" | "components", unknown>>,
): Promise<ReaderSettings> =>
  resolveReaderSettings(
    defaultReaderSettings(directory, directory),
    settings,
    join(directory, "tack.yaml"),
    "reader",
  );

/** The resource a test's pages belong to: the source at the settings' root, named `docs`. */
export const testResource = (settings: ReaderSettings) => ({
  sourceRegistrationId: "source",
  name: "docs",
  sourcePath: settings.sourceRoot,
});

/**
 * Loads every selected page, or rejects with the first page's original error. The pages
 * belong to `testResource`, and their paths are relative to the source root, unless `options`
 * says otherwise.
 */
export async function loadPages(
  settings: ReaderSettings,
  options: Partial<CorpusLoadOptions> = {},
): Promise<ReaderPage[]> {
  const report = await loadCorpusReport(settings, {
    relativeRoot: settings.sourceRoot,
    resource: testResource(settings),
    ...options,
  });
  const [first] = report.failures;
  if (first !== undefined) throw first.cause;
  return report.pages;
}
