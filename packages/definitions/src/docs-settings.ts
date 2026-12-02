import type { DocsProject } from "./docs-payloads.ts";
import type { DocsProjectSlice } from "./docs-slice.ts";
import type { SourceResource } from "./slots.ts";

/**
 * One project's docs settings: its attachments, or the docs a fixed profile gives it in their
 * place, with its writing default and its mount destination. Absent when the project has neither.
 */
export const docsSettingsOf = (
  projectName: string,
  slice: DocsProjectSlice | undefined,
  fixed: ReadonlyArray<SourceResource> | undefined,
): DocsProject | undefined => {
  const attachments = fixed ?? slice?.attachments;
  if (attachments === undefined) return undefined;
  const writing = slice?.attachments.find((attachment) => attachment.writingDefault === true);
  return {
    projectName,
    attachments: attachments.map(({ sourceRegistrationId, name }) => ({
      sourceRegistrationId,
      name,
    })),
    ...(slice?.destination === undefined ? {} : { destination: slice.destination }),
    ...(writing === undefined
      ? {}
      : {
          defaultWritingResource: {
            sourceRegistrationId: writing.sourceRegistrationId,
            name: writing.name,
          },
        }),
  };
};
