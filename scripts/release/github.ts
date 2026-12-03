import { record, text } from "../shared/json.ts";
import { run, runLines } from "../shared/process.ts";
import type { BuildRun, PullRequest } from "./experimental.ts";
import { isReleaseBranch } from "./problems.ts";

/* What the release commands read from GitHub, through the `gh` command line. */

const api = (path: string): unknown => JSON.parse(run("gh", ["api", path]));

const list = (value: unknown): ReadonlyArray<Readonly<Record<string, unknown>>> =>
  Array.isArray(value) ? value.map((item) => record(item)) : [];

/** The head branches of the open version pull requests. */
export const openReleaseBranches = (repository: string): ReadonlyArray<string> =>
  runLines("gh", [
    "pr",
    "list",
    "--repo",
    repository,
    "--state",
    "open",
    "--limit",
    "200",
    "--json",
    "headRefName",
    "--jq",
    ".[].headRefName",
  ]).filter((branch) => isReleaseBranch(branch));

/** Whether a publish run of a release is queued or in progress. */
export const isPublishing = (repository: string): boolean =>
  runLines("gh", [
    "run",
    "list",
    "--repo",
    repository,
    "--workflow",
    "publish.yml",
    "--event",
    "workflow_dispatch",
    "--limit",
    "50",
    "--json",
    "status",
    "--jq",
    ".[].status",
  ]).some((status) => status !== "completed");

/** The pull requests of a commit, as GitHub records them. */
const pullsOf = (repository: string, sha: string) =>
  list(api(`repos/${repository}/commits/${sha}/pulls`));

/** The head branches of the pull requests of this repository whose merge made a commit. */
export const mergedBranches = (repository: string, sha: string): ReadonlyArray<string> =>
  pullsOf(repository, sha).flatMap((pull) => {
    const head = record(pull["head"]);
    const branch = text(head, "ref");
    return typeof pull["merged_at"] === "string" &&
      pull["merge_commit_sha"] === sha &&
      record(head["repo"])["full_name"] === repository &&
      branch !== undefined
      ? [branch]
      : [];
  });

/** GitHub's record of a workflow run. */
export const readBuildRun = (repository: string, id: string): BuildRun => {
  const found = record(api(`repos/${repository}/actions/runs/${id}`));
  return {
    path: text(found, "path") ?? "",
    event: text(found, "event") ?? "",
    conclusion: text(found, "conclusion") ?? "",
    headRepository: text(record(found["head_repository"]), "full_name") ?? "",
    headSha: text(found, "head_sha") ?? "",
  };
};

/** The pull requests of a commit, with what decides whether an Experimental build may be published. */
export const readPulls = (repository: string, sha: string): ReadonlyArray<PullRequest> =>
  pullsOf(repository, sha).map((pull) => {
    const head = record(pull["head"]);
    return {
      number: Number(pull["number"]),
      state: text(pull, "state") ?? "",
      headSha: text(head, "sha") ?? "",
      headRepository: text(record(head["repo"]), "full_name") ?? "",
      labels: list(pull["labels"]).flatMap((item) => text(item, "name") ?? []),
    };
  });
