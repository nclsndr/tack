import { Record, Schema } from "effect";
import { lineWithStateDirectory, withStateDirectory } from "../../domain/hints/state-directory.ts";
import { jsonRecordOf, type JsonRecord } from "../../domain/identity/portable.ts";
import { commandDeclarations } from "../commands/declarations.ts";
import { commandPathOf } from "../commands/model.ts";
import type { PublicEnvelope } from "./public-outcome.ts";

const firstWords = [
  ...new Set(Record.keys(commandDeclarations).flatMap((tag) => commandPathOf(tag).slice(0, 1))),
];

/**
 * A `tack` command inside a sentence: the whole of a quoted one, or the first words of one that no
 * quotes mark, whose end the sentence does not show. "tack docs belongs to" only names a command.
 */
const commandInText = new RegExp(
  `\`(tack [^\`]+)\`|(?<=^|[\\s(])tack (?:${firstWords.join("|")})(?![\\w-]|(?: [a-z-]+)* belongs to )`,
  "gu",
);

/** A sentence whose `tack` commands name the state directory the operator chose. */
export const textWithStateDirectory = (text: string, stateDirectory: string | undefined): string =>
  text.replace(commandInText, (bare: string, quoted: string | undefined) =>
    quoted === undefined
      ? lineWithStateDirectory(bare, stateDirectory)
      : `\`${lineWithStateDirectory(quoted, stateDirectory)}\``,
  );

const isArgv = Schema.is(Schema.Array(Schema.String));

const nextWithStateDirectory = (next: Schema.Json, stateDirectory: string): Schema.Json => {
  if (typeof next === "string") return lineWithStateDirectory(next, stateDirectory);
  if (isArgv(next)) return [...withStateDirectory(next, stateDirectory)];
  return Array.isArray(next)
    ? next.map((command) => nextWithStateDirectory(command, stateDirectory))
    : next;
};

/**
 * The fields that hold what the operator wrote, never a message of Tack: the frontmatter and the
 * hooks of a resource, the input, the value and the logs of a script run with its diagnostics, and
 * the figure a review comments on.
 */
const authoredFields: ReadonlySet<string> = new Set([
  "frontmatter",
  "hooks",
  "originalInput",
  "core",
  "logs",
  "diagnostics",
  "figure",
]);

/** Whether a record is the outcome of a script run past the step whose messages name commands. */
const isScriptOutcome = (record: JsonRecord) =>
  typeof record["stage"] === "string" && record["stage"] !== "resolution";

const jsonWithStateDirectory = (json: Schema.Json, stateDirectory: string): Schema.Json => {
  if (Array.isArray(json)) return json.map((item) => jsonWithStateDirectory(item, stateDirectory));
  const record = jsonRecordOf(json);
  if (record === undefined || isScriptOutcome(record)) return json;
  return Record.map(record, (value, key) => {
    if (authoredFields.has(key)) return value;
    if (key === "next") return nextWithStateDirectory(value, stateDirectory);
    return (key === "message" || key === "remedy") && typeof value === "string"
      ? textWithStateDirectory(value, stateDirectory)
      : jsonWithStateDirectory(value, stateDirectory);
  });
};

/**
 * An envelope whose every suggested command names the state directory the operator chose: in the
 * `message` and `remedy` of its diagnostics and payloads, and in each `next` they hold. What the
 * operator wrote, such as a skill's frontmatter or what a script returned, logged or threw, stays as
 * it is. The envelope's own `next` comes from its view, which names the directory itself.
 */
export const envelopeWithStateDirectory = (
  envelope: PublicEnvelope,
  stateDirectory: string | undefined,
): PublicEnvelope => {
  if (stateDirectory === undefined) return envelope;
  const payload = (json: Schema.Json | null) =>
    json === null ? null : jsonWithStateDirectory(json, stateDirectory);
  return {
    ...envelope,
    diagnostics: envelope.diagnostics.map((diagnostic) => {
      const { details, message } = diagnostic;
      const record = details === undefined ? undefined : jsonRecordOf(details);
      if (record !== undefined && isScriptOutcome(record)) return diagnostic;
      return {
        ...diagnostic,
        message: textWithStateDirectory(message, stateDirectory),
        ...(details === undefined
          ? {}
          : { details: jsonWithStateDirectory(details, stateDirectory) }),
      };
    }),
    applied: payload(envelope.applied),
    plan: payload(envelope.plan),
    result: payload(envelope.result),
  };
};
