import { Schema } from "effect";
import {
  DocsDestinationSchema,
  type DocsProjectSlice,
  DocsResourceReferenceSchema,
} from "./slice.ts";
import { ProjectNameSchema } from "../shared/identity.ts";
import type { SourceResource } from "../sources/resource.ts";

/** Compares two docs references within one settings record. */
const referenceKey = (resource: typeof DocsResourceReferenceSchema.Type) =>
  `${resource.sourceRegistrationId}\u0000${resource.name}`;

/** One project's docs settings: its attachments, mount destination and writing default. */
export const DocsProjectSchema = Schema.Struct({
  projectName: ProjectNameSchema,
  attachments: Schema.Array(DocsResourceReferenceSchema),
  destination: Schema.optionalKey(DocsDestinationSchema),
  defaultWritingResource: Schema.optionalKey(DocsResourceReferenceSchema),
}).check(
  Schema.makeFilter((value) => {
    const identities = value.attachments.map((entry) => referenceKey(entry));
    return [
      ...(new Set(identities).size === identities.length
        ? []
        : ["Docs attachments must be unique."]),
      ...(value.defaultWritingResource === undefined ||
      identities.includes(referenceKey(value.defaultWritingResource))
        ? []
        : ["The default writing resource must be attached."]),
    ];
  }),
);
export type DocsProject = typeof DocsProjectSchema.Type;

/** The `docs attach`, `docs detach` and `docs configure` payload: the project's docs settings after the call. */
export const DocsSettingsPayloadSchema = Schema.Struct({
  kind: Schema.Literal("docs-settings"),
  ...DocsProjectSchema.fields,
});

/** Whether two references name one resource of one source. */
const sameResource = (left: SourceResource, right: SourceResource) =>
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
