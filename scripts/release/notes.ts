import { type ConventionalTitle, parseTitle } from "./conventional.ts";

/** The headings of a release's notes, in order, and which titles go under each. */
const sections: ReadonlyArray<{
  readonly heading: string;
  readonly holds: (title: ConventionalTitle) => boolean;
}> = [
  { heading: "Breaking", holds: ({ breaking }) => breaking },
  { heading: "Features", holds: ({ type, breaking }) => type === "feat" && breaking === false },
  { heading: "Fixes", holds: ({ type, breaking }) => type === "fix" && breaking === false },
];

const line = ({ scope, summary }: ConventionalTitle) =>
  `- ${scope === undefined ? "" : `**${scope}**: `}${summary}`;

/**
 * Groups commit titles under Breaking, Features and Fixes, in the order given; titles of another
 * type or form stay out.
 */
export const releaseNotes = (titles: ReadonlyArray<string>): string => {
  const parsed = titles.flatMap((title) => parseTitle(title) ?? []);
  const written = sections.flatMap(({ heading, holds }) => {
    const lines = parsed.filter((title) => holds(title)).map((title) => line(title));
    return lines.length === 0 ? [] : [`## ${heading}\n\n${lines.join("\n")}\n`];
  });
  return written.length === 0 ? "No user-facing changes.\n" : written.join("\n");
};
