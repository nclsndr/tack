import { Schema } from "effect";
import { NamespaceSchema } from "../choices/choice-schema.ts";

/**
 * One guidance skill Tack generates for a namespace, as `sync` and `status` report it: its name,
 * the `SKILL.md` Tack writes in its state directory, the hash of the inputs it is rendered from, and
 * whether the copy on disk is that text (`current`), another one (`stale`), or absent (`missing`).
 * A sync rewrites a stale or missing copy before it links it.
 */
export const GeneratedSkillReportSchema = Schema.Struct({
  namespace: NamespaceSchema,
  name: Schema.String,
  path: Schema.String,
  inputs: Schema.String,
  state: Schema.Literals(["current", "stale", "missing"]),
});

/** One guidance skill Tack generates for a namespace, as `sync` and `status` report it. */
export type GeneratedSkillReport = typeof GeneratedSkillReportSchema.Type;
