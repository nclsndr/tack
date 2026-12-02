import { resourceAddressIdentity } from "../sources/catalog-schema.ts";

/** One docs resource by source and name, as the docs slice of state stores it. */
export { DocsResourceReferenceSchema } from "@tackup/definitions";
import { DocsResourceReferenceSchema } from "@tackup/definitions";
export type DocsResourceReference = typeof DocsResourceReferenceSchema.Type;
/** Compares docs identities without conflating resources from different sources. */
export const docsResourceIdentity = (resource: DocsResourceReference): string =>
  resourceAddressIdentity({ ...resource, kind: "docs" });
