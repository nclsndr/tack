import { Schema } from "effect";

/** The first-party extensions Tack knows when it is built: a closed list. */
export const extensionIds = ["docs", "scripts"] as const;

/** One first-party extension. */
export type ExtensionId = (typeof extensionIds)[number];

/** Decodes an extension ID, as a link record's owner or a state slice key spells it. */
export const ExtensionIdSchema = Schema.Literals(extensionIds);
