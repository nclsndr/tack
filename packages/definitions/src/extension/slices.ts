import { Schema } from "effect";
import { DocsProjectSliceSchema } from "../docs/slice.ts";
import type { ExtensionId } from "./ids.ts";

/**
 * The state slice of each extension: one machine-wide part and one part on each project record.
 * The core validates both, on or off, stores them in canonical order and deletes a project's part
 * with its project. While the extension is off, nothing else changes them.
 */
const extensionSlices = {
  docs: { machine: Schema.Struct({}), project: DocsProjectSliceSchema },
  scripts: { machine: Schema.Struct({}), project: Schema.Struct({}) },
} as const;

/** The machine-wide parts of the extensions' slices, one optional key per extension. */
export const MachineSlicesSchema = Schema.Struct({
  docs: Schema.optionalKey(extensionSlices.docs.machine),
  scripts: Schema.optionalKey(extensionSlices.scripts.machine),
});

/** The parts of the extensions' slices on one project record, one optional key per extension. */
export const ProjectSlicesSchema = Schema.Struct({
  docs: Schema.optionalKey(extensionSlices.docs.project),
  scripts: Schema.optionalKey(extensionSlices.scripts.project),
});

/** The part of one project record an extension owns, as its slice schema decodes it. */
export type ProjectSliceOf<Id extends ExtensionId> = (typeof ProjectSlicesSchema.Type)[Id];
