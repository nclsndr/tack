import { Schema } from "effect";
import { oneLine } from "../word-lists.ts";
import { agentSkillLimits } from "./catalog-schema.ts";
import {
  SourceLengthWarningSchema,
  type AgentDescriptionWarningSchema,
  type SourceDeclaration,
  type SourceGuidanceWarningSchema,
  type SourceWarningSchema,
} from "./source-schema.ts";

/** The characters of a source description: one sentence that names what the source holds. */
export const sourceDescriptionLimit = 160;

/** The characters of one guidance `when` line: one short trigger. */
export const guidanceWhenLimit = 120;

/**
 * The characters of every `when` line of one source's guidance together, as the description of its
 * guidance skill joins them ({@link guidanceWhens}), separators included.
 */
export const guidanceWhensLimit = 360;

/** The UTF-8 bytes of one guidance body. */
export const guidanceBodyLimit = 1024;

/** The UTF-8 bytes of every body of one source's guidance together, which its guidance skill inlines. */
export const guidanceBodiesLimit = 2048;

/** The UTF-8 size of `text`, the size an agent reads. */
const byteLength = (text: string) => new TextEncoder().encode(text).length;

/** One source's guidance, as its declaration holds it. */
export type Guidance = NonNullable<SourceDeclaration["guidance"]>;

/** Why a description is too long, at its field, or nothing. */
const descriptionProblems = (description: string): ReadonlyArray<string> =>
  description.length > sourceDescriptionLimit
    ? [
        `The description has ${description.length} characters, over the ${sourceDescriptionLimit} a source description takes: keep it to one sentence that names what the source holds.`,
      ]
    : [];

/** Why a `when` line is too long, at its field, or nothing. */
const whenProblems = (when: string): ReadonlyArray<string> =>
  when.length > guidanceWhenLimit
    ? [
        `This when has ${when.length} characters, over the ${guidanceWhenLimit} one takes: say in one short line when the guidance applies.`,
      ]
    : [];

/** Why a body is too long, at its field, or nothing. */
const bodyProblems = (body: string): ReadonlyArray<string> =>
  byteLength(body) > guidanceBodyLimit
    ? [
        `This body has ${byteLength(body)} bytes, over the ${guidanceBodyLimit} one takes: keep only what agents need, and move the rest to a skill or a doc of the source.`,
      ]
    : [];

/** A `when` line as the clause of a sentence: one line, no final period, and a lowercase first word. */
const whenClause = (when: string) => {
  const line = oneLine(when).replace(/\.$/u, "");
  // An acronym such as API keeps its case: only a capital before a lowercase letter goes down.
  return line.replace(/^\p{Lu}(?=\p{Ll})/u, (first) => first.toLowerCase());
};

/** What joins two `when` clauses in the description of a guidance skill. */
const whenSeparator = "; ";

/**
 * The `when` lines of one source's guidance as the description of its guidance skill says them:
 * each as a clause, joined by `; `. {@link guidanceWhensLimit} measures this text, so the
 * description keeps to its limit whatever the number of entries.
 */
export const guidanceWhens = (guidance: Guidance) =>
  guidance.map((entry) => whenClause(entry.when)).join(whenSeparator);

/**
 * Why a source's guidance is too long as a whole, at the `guidance` field: its `when` lines as the
 * guidance skill's description joins them, or its bodies together, which the guidance skill shows
 * in full. Each names the size of each entry, so an author sees which to shorten.
 */
const guidanceProblems = (guidance: Guidance): ReadonlyArray<string> => {
  const whens = guidanceWhens(guidance).length;
  const bodies = guidance.reduce((total, entry) => total + byteLength(entry.body), 0);
  const sizes = (size: (entry: Guidance[number]) => number) =>
    guidance.map((entry, index) => `guidance[${index}]: ${size(entry)}`).join(", ");
  return [
    ...(whens > guidanceWhensLimit
      ? [
          `The when lines take ${whens} characters in all as the guidance skill's description joins them, with ${whenSeparator.length} for each "${whenSeparator}" between two (${sizes((entry) => whenClause(entry.when).length)}), over the ${guidanceWhensLimit} they take together: shorten them, or merge some.`,
        ]
      : []),
    ...(bodies > guidanceBodiesLimit
      ? [
          `The bodies have ${bodies} bytes in all (${sizes((entry) => byteLength(entry.body))}), over the ${guidanceBodiesLimit} they take together: shorten them.`,
        ]
      : []),
  ];
};

/**
 * Whether a warning is about text past a limit, by its code: guidance past a limit, shortened or
 * without a skill, or an agent's description.
 */
const isLengthWarning = Schema.is(SourceLengthWarningSchema);

/**
 * Each warning about text of `sources` past a limit, by {@link isLengthWarning}, as a diagnostic
 * whose message names the source's folder and the field, or the agent and its file, so a text view
 * shows it alone, and whose details name the source and the field for automation. Every command
 * that reads the sources and reports their health says it; none changes a source's health or an
 * exit code.
 */
export const sourceLengthWarnings = (
  sources: ReadonlyArray<{
    readonly registration: { readonly id: string; readonly canonicalPath: string };
    readonly warnings?: ReadonlyArray<typeof SourceWarningSchema.Type>;
  }>,
) =>
  sources.flatMap(({ registration, warnings = [] }) =>
    warnings.filter(isLengthWarning).map((warning) => {
      const source = {
        sourceRegistrationId: registration.id,
        sourcePath: registration.canonicalPath,
        field: warning.field,
      };
      return warning.code === "agent-description-long"
        ? {
            code: warning.code,
            message: warning.message,
            severity: "warning" as const,
            details: { ...source, agent: warning.agent, path: warning.path },
          }
        : {
            code: warning.code,
            message: `The tack.yaml of the source at ${registration.canonicalPath} (${warning.field}): ${warning.message}`,
            severity: "warning" as const,
            details: source,
          };
    }),
  );

/**
 * The warning about an agent of a source whose description passes the characters of a skill
 * description, or none: the agent stays in the catalog and linked.
 */
export const agentDescriptionWarnings = (agent: {
  readonly name: string;
  readonly path: string;
  readonly description: string;
}): ReadonlyArray<typeof AgentDescriptionWarningSchema.Type> =>
  agent.description.length > agentSkillLimits.description
    ? [
        {
          code: "agent-description-long",
          agent: agent.name,
          path: agent.path,
          field: "description",
          message: `The agent ${agent.name} at ${agent.path} has a description of ${agent.description.length} characters, over the ${agentSkillLimits.description} of a skill description. Tack still links it: shorten it to when to use the agent, as harnesses read every agent's description.`,
        },
      ]
    : [];

/**
 * A warning per description, `when` line or body of a declaration past its limit, and per limit
 * its `when` lines or bodies pass together, each at its field with its size and the limit. The
 * source stays healthy and keeps its links and its guidance skill, which inlines every body and
 * shortens only what its description cannot hold.
 */
export const guidanceLimitWarnings = (
  declaration: Pick<SourceDeclaration, "description" | "guidance">,
): ReadonlyArray<typeof SourceGuidanceWarningSchema.Type> => {
  const guidance = declaration.guidance ?? [];
  const at = (field: string) => (message: string) => ({
    code: "source-guidance-long" as const,
    field,
    message,
  });
  return [
    ...descriptionProblems(declaration.description ?? "").map(at("description")),
    ...guidance.flatMap((entry, index) => [
      ...whenProblems(entry.when).map(at(`guidance[${index}].when`)),
      ...bodyProblems(entry.body).map(at(`guidance[${index}].body`)),
    ]),
    ...guidanceProblems(guidance).map(at("guidance")),
  ];
};
