import { isPlainVersion } from "./bump.ts";

/** First minor release that may write each state format. A format needs a new minor number. */
const stateFormatMilestones = [
  { format: 1, minor: 1 },
  { format: 2, minor: 3 },
] as const;

/** The minor number of a plain `0.y.z` version. */
const minorOf = (version: string): number => Number(version.split(".")[1]);

/**
 * Refuses a state format the branch's version cannot ship: one without a milestone, one older than
 * the newest milestone, or one whose milestone is more than the next minor release away. A branch
 * may write a format one minor ahead of its version, because only the release raises the version;
 * `stateFormatReleaseProblems` then refuses any release below the milestone.
 */
export const stateFormatVersionProblems = (
  format: number,
  version: string,
): ReadonlyArray<string> => {
  const disordered = stateFormatMilestones.flatMap((current, index) => {
    const previous = index === 0 ? undefined : stateFormatMilestones[index - 1];
    return previous === undefined
      ? []
      : [
          ...(current.minor <= previous.minor
            ? [
                `State format ${current.format} needs a newer minor version than format ${previous.format}.`,
              ]
            : []),
          ...(current.format <= previous.format
            ? [`State format ${current.format} must be greater than format ${previous.format}.`]
            : []),
        ];
  });
  const milestone = stateFormatMilestones.find((item) => item.format === format);
  const newest = stateFormatMilestones.at(-1);
  return [
    ...disordered,
    ...(milestone === undefined ? [`State format ${format} has no minor-version milestone.`] : []),
    ...(milestone !== undefined && newest !== undefined && newest.format !== format
      ? [`State format ${newest.format} has a milestone, but this release writes format ${format}.`]
      : []),
    ...(isPlainVersion(version) === false
      ? [`Version ${version} is not plain 0.y.z.`]
      : milestone !== undefined && minorOf(version) < milestone.minor - 1
        ? [
            `State format ${format} ships in minor version ${milestone.minor}, more than one minor release after ${version}.`,
          ]
        : []),
  ];
};

/** Refuses a release below the minor version that first writes the newest state format. */
export const stateFormatReleaseProblems = (target: string): ReadonlyArray<string> => {
  const newest = stateFormatMilestones.at(-1);
  return newest !== undefined && minorOf(target) < newest.minor
    ? [
        `State format ${newest.format} ships in minor version ${newest.minor}: ${target} is below it. Choose minor.`,
      ]
    : [];
};
