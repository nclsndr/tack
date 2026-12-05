/**
 * The Markdown options of the reader: Rspress's MDX pipeline as the website runs it, plus the
 * reader's one remark plugin. Both reader engines compile pages with these options, and
 * `markdown-parity.test.ts` checks that every website docs page renders the same through them as
 * through the website's own options.
 */
import { remarkSourceBlocks } from "./source.ts";

type SourceBlocksOptions = NonNullable<Parameters<typeof remarkSourceBlocks>[0]>;

/**
 * The website's Markdown options (`apps/website/rspress.config.ts`): none, so Rspress's defaults.
 * The parity test fails when the website sets some and this does not follow.
 */
export const websiteMarkdown = {};

/** The reader's Markdown options for Rspress's MDX loader: the website's, plus source blocks. */
export function readerMarkdown(sourceOptions: SourceBlocksOptions) {
  const sourceBlocks: [typeof remarkSourceBlocks, SourceBlocksOptions] = [
    remarkSourceBlocks,
    sourceOptions,
  ];
  return {
    ...websiteMarkdown,
    remarkPlugins: [sourceBlocks],
    // The reader serves a corpus as it is: a link or image it cannot resolve stays as authored.
    link: { checkDeadLinks: false },
    image: { checkDeadImages: false },
  };
}
