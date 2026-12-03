import { parseTitle } from "./conventional.ts";

/**
 * The bumps a release takes. `patch` is non-breaking and `minor` is breaking, as below 1.0;
 * `current` releases the version the manifests already state, for the first release only.
 */
const bumps = ["current", "patch", "minor"] as const;
export type Bump = (typeof bumps)[number];

/** Reads the bump a workflow input names, such as `patch (non-breaking)`. */
export const readBump = (input: string): Bump => {
  const bump = bumps.find((known) => known === input.split(" ")[0]);
  if (bump === undefined) throw new Error(`"${input}" is not current, patch or minor.`);
  return bump;
};

/** The branch of the pull request that raises the version. */
export const releaseBranch = (version: string): string => `chore/release-v${version}`;

/** Whether a branch is one a release pull request comes from. */
export const isReleaseBranch = (branch: string): boolean =>
  /^chore\/release-v0\.\d+\.\d+$/.test(branch);

/** Why a bump cannot carry these commits: a `patch` holds no breaking change. */
export const breakingProblem = (bump: Bump, titles: ReadonlyArray<string>): string | undefined => {
  if (bump !== "patch") return undefined;
  const breaking = titles.find((title) => parseTitle(title)?.breaking === true);
  return breaking === undefined
    ? undefined
    : `A patch cannot hold the breaking change "${breaking}". Choose minor.`;
};

/** What a release check reads from the branch, GitHub and npm. */
export type ReleaseFacts = {
  readonly bump: Bump;
  /** The version the manifests state. */
  readonly current: string;
  /** The version to release. */
  readonly target: string;
  readonly tags: ReadonlyArray<string>;
  /** The versions npm has for either package. */
  readonly published: ReadonlyArray<string>;
  /** The head branches of the open version pull requests. */
  readonly openReleaseBranches: ReadonlyArray<string>;
  /** Whether a publish run is queued or in progress. */
  readonly publishing: boolean;
  /** The commit titles since the last tag. */
  readonly titles: ReadonlyArray<string>;
};

/** Every reason to refuse a release; none when it may go. */
export const releaseProblems = (facts: ReleaseFacts): ReadonlyArray<string> => {
  const { bump, current, target, tags } = facts;
  const others = facts.openReleaseBranches.filter((branch) => branch !== releaseBranch(target));
  const breaking = breakingProblem(bump, facts.titles);
  return [
    ...(bump === "current" && tags.length > 0
      ? ["`current` is only for the first release. Choose patch or minor."]
      : []),
    ...(bump !== "current" && tags.includes(`v${current}`) === false
      ? [`v${current} has no tag: merge and release it, or choose current for the first release.`]
      : []),
    ...(tags.includes(`v${target}`) ? [`The tag v${target} already exists.`] : []),
    ...(facts.published.includes(target) ? [`Version ${target} is already on npm.`] : []),
    ...(others.length > 0
      ? [`An open release pull request stands in the way: ${others.join(", ")}.`]
      : []),
    ...(facts.publishing ? ["A publish run is queued or in progress. Wait for it."] : []),
    ...(breaking === undefined ? [] : [breaking]),
  ];
};
