import type { DocsProject } from "./docs-payloads.ts";
import type { DocsProjectSlice } from "./docs-slice.ts";
import type { SourceResource } from "./slots.ts";

/** Whether two references name one resource of one source. */
export const sameResource = (left: SourceResource, right: SourceResource) =>
  left.sourceRegistrationId === right.sourceRegistrationId && left.name === right.name;

/**
 * One project's docs settings: its attachments with the docs its profile layers bring, or the docs
 * a fixed profile gives it in their place, with its writing default and its mount destination.
 * Absent when the project has none of them.
 */
export const docsSettingsOf = (
  projectName: string,
  slice: DocsProjectSlice | undefined,
  fixed: ReadonlyArray<SourceResource> | undefined,
  layered: ReadonlyArray<SourceResource>,
): DocsProject | undefined => {
  if (fixed === undefined && slice === undefined && layered.length === 0) return undefined;
  const own = slice?.attachments ?? [];
  const attachments = fixed ?? [
    ...own,
    ...layered.filter(
      (resource, index) =>
        own.some((attachment) => sameResource(attachment, resource)) === false &&
        layered.findIndex((other) => sameResource(other, resource)) === index,
    ),
  ];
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

/** The slice that stores one project's docs settings: its attachments, its writing default and its destination. */
export const docsSliceOf = (settings: DocsProject): DocsProjectSlice => ({
  attachments: settings.attachments.map((resource) => ({
    ...resource,
    ...(settings.defaultWritingResource !== undefined &&
    sameResource(resource, settings.defaultWritingResource)
      ? { writingDefault: true as const }
      : {}),
  })),
  ...(settings.destination === undefined ? {} : { destination: settings.destination }),
});
