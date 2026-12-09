import { shellWord } from "@tackup/definitions";
import { Schema } from "effect";

/**
 * The commands a failure names as its fix, each as the argv of a `tack` command line that starts
 * with `tack`, such as `["tack", "catalog"]`. A failure carries them as data beside its message, as a
 * doctor check carries its `next`, so the host fills the envelope's `next` without reading prose.
 */
export const NextCommandsSchema = Schema.Array(
  Schema.Array(Schema.String).check(Schema.isMinLength(1)),
);

/** Commands a failure names as its fix; see {@link NextCommandsSchema}. */
export type NextCommands = typeof NextCommandsSchema.Type;

/** A whole argument vector as one shell line, such as a doctor check's `next`. */
export const argvLine = (argv: ReadonlyArray<string>): string => argv.map(shellWord).join(" ");

/**
 * The command that registers project `name` from any folder, its repository named by a `PATH`
 * placeholder; from inside the repository the flag can go.
 */
export const projectAddAnywhere = (name: string): ReadonlyArray<string> => [
  "tack",
  "project",
  "add",
  name,
  "--repository-cwd",
  "PATH",
];
