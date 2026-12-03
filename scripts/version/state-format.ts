import { isPlainVersion } from "./bump.ts";

/** First minor release that may write each state format. A format needs a new minor number. */
const stateFormatMilestones = [{ format: 1, minor: 1 }] as const;

/** Refuses a format change without a new minor release, including a reused format number. */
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
  return [
    ...disordered,
    ...(milestone === undefined ? [`State format ${format} has no minor-version milestone.`] : []),
    ...(isPlainVersion(version) === false
      ? [`Version ${version} is not plain 0.y.z.`]
      : milestone !== undefined && Number(version.split(".")[1]) < milestone.minor
        ? [`State format ${format} requires minor version ${milestone.minor} or later.`]
        : []),
  ];
};
