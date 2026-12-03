import { experimentalSuffix, experimentalVersionPattern } from "../version/experimental.ts";

/*
 * Whether an Experimental build of a pull request may be published. A pull request wrote the build
 * run and its packages, so only GitHub's own record of the run and the packages' manifests count.
 */

/** The label that publishes an Experimental build of a pull request. */
const label = "publish-experimental";

/** The workflow that builds the packages. */
const buildWorkflow = ".github/workflows/experimental-build.yml";

/** GitHub's record of the run that built the packages. */
export type BuildRun = {
  readonly path: string;
  readonly event: string;
  readonly conclusion: string;
  readonly headRepository: string;
  readonly headSha: string;
};

/** A pull request whose commits include the built one. */
export type PullRequest = {
  readonly number: number;
  readonly state: string;
  readonly headSha: string;
  readonly headRepository: string;
  readonly labels: ReadonlyArray<string>;
};

type Manifest = Readonly<Record<string, unknown>>;

/** Everything the decision reads. */
export type BuildEvidence = {
  readonly repository: string;
  readonly run: BuildRun;
  readonly pulls: ReadonlyArray<PullRequest>;
  /** The files the run uploaded. */
  readonly files: ReadonlyArray<string>;
  /** The manifests inside those files. */
  readonly manifests: ReadonlyArray<Manifest>;
};

const runProblems = ({ repository, run }: BuildEvidence): ReadonlyArray<string> => [
  ...(run.path === buildWorkflow ? [] : ["The run is not of experimental-build.yml."]),
  ...(run.event === "pull_request" ? [] : ["The run is not of a pull request."]),
  ...(run.conclusion === "success" ? [] : ["The build did not succeed."]),
  ...(run.headRepository === repository ? [] : ["The build is of a fork, which never publishes."]),
];

/**
 * Why the packages may not be published: they must be exactly the two, carry this pull request's
 * version, and set no lifecycle script and no publish option beyond public access.
 */
const artifactProblems = (
  { files, manifests }: BuildEvidence,
  pr: number,
  sha: string,
): ReadonlyArray<string> => {
  const suffix = experimentalSuffix(pr, sha);
  const names = manifests.map(({ name }) => String(name)).sort();
  const versions = new Set(manifests.map(({ version }) => String(version)));
  const [version = ""] = versions;
  return [
    ...([...files].sort().join() === "cli.tgz,docs.tgz"
      ? []
      : [`The build holds ${files.join(", ")}, not exactly cli.tgz and docs.tgz.`]),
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

/** The decision: a build that may be published, or every reason it may not. */
export type ExperimentalDecision =
  | { readonly allowed: true; readonly pr: number; readonly version: string }
  | { readonly allowed: false; readonly problems: ReadonlyArray<string> };

/** Decides whether a finished build may be published. */
export const decideExperimental = (evidence: BuildEvidence): ExperimentalDecision => {
  const { repository, run, pulls, manifests } = evidence;
  const refused = (problems: ReadonlyArray<string>) => ({ allowed: false, problems }) as const;
  const fromRun = runProblems(evidence);
  if (fromRun.length > 0) return refused(fromRun);
  const [pull, ...more] = pulls.filter(
    ({ state, headSha, headRepository }) =>
      state === "open" && headSha === run.headSha && headRepository === repository,
  );
  if (pull === undefined || more.length > 0)
    return refused([
      `${run.headSha} is not the head of exactly one open pull request of this repository.`,
    ]);
  if (pull.labels.includes(label) === false)
    return refused([`Pull request ${pull.number} no longer has the label ${label}.`]);
  const problems = artifactProblems(evidence, pull.number, run.headSha);
  return problems.length > 0
    ? refused(problems)
    : { allowed: true, pr: pull.number, version: String(manifests[0]?.["version"]) };
};
