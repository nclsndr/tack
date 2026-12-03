/**
 * The notes of a GitHub Release, from the Conventional Commit titles since the last tag.
 *
 * Usage: bun scripts/release-notes.ts <tag>
 */
import { execFileSync } from "node:child_process";

const conventional = /^(?<type>[a-z]+)(?:\((?<scope>[^)]*)\))?(?<breaking>!)?: (?<summary>.+)$/;

/** Whether a commit title marks a breaking change, such as `feat(cli)!: drop a flag`. */
export const isBreaking = (subject: string): boolean =>
  conventional.exec(subject)?.groups?.["breaking"] === "!";

/** The headings of the notes, in order, and which title goes under each. */
const sections = [
  { heading: "Breaking", holds: (_type: string, breaking: boolean) => breaking },
  {
    heading: "Features",
    holds: (type: string, breaking: boolean) => type === "feat" && breaking === false,
  },
  {
    heading: "Fixes",
    holds: (type: string, breaking: boolean) => type === "fix" && breaking === false,
  },
] as const;

/** Groups titles under Breaking, Features and Fixes, newest first as given; other types stay out. */
export const releaseNotes = (subjects: ReadonlyArray<string>): string => {
  const titles = subjects.flatMap((subject) => {
    const groups = conventional.exec(subject)?.groups;
    return groups === undefined
      ? []
      : [
          {
            type: groups["type"] ?? "",
            breaking: groups["breaking"] === "!",
            line: `- ${groups["scope"] === undefined ? "" : `**${groups["scope"]}**: `}${groups["summary"] ?? ""}`,
          },
        ];
  });
  const written = sections.flatMap(({ heading, holds }) => {
    const lines = titles.flatMap(({ type, breaking, line }) =>
      holds(type, breaking) ? [line] : [],
    );
    return lines.length === 0 ? [] : [`## ${heading}\n\n${lines.join("\n")}\n`];
  });
  return written.length === 0 ? "No user-facing changes.\n" : written.join("\n");
};

/** The titles of the commits after the tag before `reference`, newest first; all when it has none. */
export const subjectsSinceLastTag = (reference: string): ReadonlyArray<string> => {
  const git = (...args: ReadonlyArray<string>) =>
    execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const tags = git("tag", "--merged", reference, "--list", "v*", "--sort=-v:refname")
    .split("\n")
    .filter((tag) => tag !== "" && tag !== reference);
  const [previous] = tags;
  return git("log", "--format=%s", previous === undefined ? reference : `${previous}..${reference}`)
    .split("\n")
    .filter((subject) => subject !== "");
};

if (import.meta.main) {
  const [tag] = process.argv.slice(2);
  if (tag === undefined) throw new Error("Usage: bun scripts/release-notes.ts <tag>");
  process.stdout.write(releaseNotes(subjectsSinceLastTag(tag)));
}
