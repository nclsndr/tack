import { isBreaking } from "./release-notes.ts";
import { nextVersion } from "./version-lockstep.ts";

/*
 * What the release workflows decide, without GitHub, Git or npm: the versions, what stands in the way
 * of a release, which commit gets a tag, and whether an Experimental build may be published.
 */

/**
 * The bumps a release takes. `patch` is non-breaking and `minor` is breaking, as below 1.0;
 * `current` releases the version the manifests already state, for the first release only.
 */
export const bumps = ["current", "patch", "minor"] as const;
export type Bump = (typeof bumps)[number];

export const isBump = (value: string): value is Bump => bumps.some((bump) => bump === value);

/** The branch of the pull request that raises the version. */
export const releaseBranch = (version: string): string => `chore/release-v${version}`;
export const releaseBranchPattern = /^chore\/release-v0\.\d+\.\d+$/;

/** The label that publishes an Experimental build of a pull request. */
export const experimentalLabel = "publish-experimental";

/** The only dist-tag an Experimental build gets, which no range and no default install selects. */
export const experimentalTag = "exp";

/** An Experimental build's version: the next patch, the pull request and its head commit. */
export const experimentalVersionPattern =
  /^0\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)-exp\.pr[1-9]\d*\.g[0-9a-f]{7}$/;

/** The part of an Experimental version that names the pull request and the commit. */
const experimentalSuffix = (pr: number, sha: string): string => `-exp.pr${pr}.g${sha.slice(0, 7)}`;

/**
 * The version of an Experimental build, such as `0.1.1-exp.pr140.g2cc0baa`: it sorts after the
 * current version and before the next patch. The `g` keeps a commit of digits only a valid identifier.
 *
 * @param current - The version the manifests state.
 * @param sha - The full hash of the pull request's head commit.
 */
export const experimentalVersion = (current: string, pr: number, sha: string): string => {
  if (Number.isSafeInteger(pr) === false || pr < 1)
    throw new Error(`"${pr}" is not a pull request number.`);
  if (/^[0-9a-f]{40}$/.test(sha) === false) throw new Error(`"${sha}" is not a full commit hash.`);
  return `${nextVersion(current, "patch")}${experimentalSuffix(pr, sha)}`;
};

/** Why a bump cannot carry these commits: a `patch` holds no breaking change. */
export const breakingProblem = (
  bump: Bump,
  subjects: ReadonlyArray<string>,
): string | undefined => {
  if (bump !== "patch") return undefined;
  const breaking = subjects.find(isBreaking);
  return breaking === undefined
    ? undefined
    : `A patch cannot hold the breaking change "${breaking}". Choose minor.`;
};

/** What the release check reads from the branch, GitHub and npm. */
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
  readonly subjects: ReadonlyArray<string>;
};

/** Every reason to refuse a release; none when it may go. */
export const releaseProblems = (facts: ReleaseFacts): ReadonlyArray<string> => {
  const { bump, current, target, tags } = facts;
  const others = facts.openReleaseBranches.filter((branch) => branch !== releaseBranch(target));
  const breaking = breakingProblem(bump, facts.subjects);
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

/** What the tagging run does: nothing, or a tag that it creates or finds, then the publish. */
export type TagDecision =
  | { readonly kind: "none"; readonly reason: string }
  | { readonly kind: "tag"; readonly tag: string; readonly create: boolean };

/**
 * Decides whether a commit gets the tag of its version. A push qualifies when it merged a version
 * pull request; a manual run only for the first release, while no version has a tag.
 *
 * @param facts.tags - Each `v*` tag and the commit it names.
 * @param facts.releaseMerge - Whether the commit merged a version pull request of this repository.
 */
export const tagDecision = (facts: {
  readonly event: string;
  readonly version: string;
  readonly head: string;
  readonly tags: ReadonlyMap<string, string>;
  readonly releaseMerge: boolean;
}): TagDecision => {
  const tag = `v${facts.version}`;
  const tagged = facts.tags.get(tag);
  if (tagged === facts.head) return { kind: "tag", tag, create: false };
  if (tagged !== undefined) return { kind: "none", reason: `${tag} names ${tagged}.` };
  const allowed = facts.event === "push" ? facts.releaseMerge : facts.tags.size === 0;
  return allowed
    ? { kind: "tag", tag, create: true }
    : { kind: "none", reason: `${facts.event} on ${facts.head} does not release ${tag}.` };
};

/**
 * Why the packages that a pull request built may not be published. They are its own code, so the
 * check reads only their manifests: the two names, the version of this pull request and commit, no
 * lifecycle script, and no publish option beyond public access.
 */
export const artifactProblems = (
  manifests: ReadonlyArray<Readonly<Record<string, unknown>>>,
  run: { readonly pr: number; readonly sha: string },
): ReadonlyArray<string> => {
  const suffix = experimentalSuffix(run.pr, run.sha);
  const names = manifests.map(({ name }) => String(name)).sort();
  const versions = new Set(manifests.map(({ version }) => String(version)));
  const [version = ""] = versions;
  return [
    ...(names.join() === "@tackup/cli,@tackup/docs"
      ? []
      : [`The build holds ${names.join(", ")}, not exactly @tackup/cli and @tackup/docs.`]),
    ...(versions.size === 1 && experimentalVersionPattern.test(version) && version.endsWith(suffix)
      ? []
      : [`The version ${[...versions].join(", ")} is not one 0.y.z${suffix} version.`]),
    ...manifests.flatMap(({ name, publishConfig, scripts }) => [
      ...(JSON.stringify(publishConfig) === '{"access":"public"}'
        ? []
        : [`${String(name)} sets a publishConfig other than public access.`]),
      ...(scripts === undefined ? [] : [`${String(name)} declares scripts.`]),
    ]),
  ];
};
