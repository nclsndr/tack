/**
 * Decides whether a finished `experimental-build.yml` run may publish. `publish.yml` runs it from
 * the default branch, so it never runs the pull request's code: it reads GitHub's own record of the
 * run and the manifests inside the two tarballs. It writes nothing and sets `version` and `pr`.
 *
 * Usage: RUN_ID=<id> TARBALLS=<directory of cli.tgz and docs.tgz> bun scripts/experimental-check.ts
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { capture, lines, refuse, required, setOutputs } from "./release-cli.ts";
import { artifactProblems, experimentalLabel } from "./release-rules.ts";

const repository = required("GITHUB_REPOSITORY");
const runId = required("RUN_ID");
if (/^\d+$/.test(runId) === false) throw new Error("RUN_ID is not a number.");
const directory = required("TARBALLS");

const field = (path: string) =>
  capture("gh", "api", `repos/${repository}/actions/runs/${runId}`, "--jq", `${path} // ""`);
const sha = field(".head_sha");
const runProblems = [
  ...(field(".path") === ".github/workflows/experimental-build.yml"
    ? []
    : ["The run is not of experimental-build.yml."]),
  ...(field(".event") === "pull_request" ? [] : ["The run is not of a pull request."]),
  ...(field(".conclusion") === "success" ? [] : ["The build did not succeed."]),
  ...(field(".head_repository.full_name") === repository
    ? []
    : ["The build is of a fork, which never publishes."]),
];
refuse(runProblems);

const pulls = lines(
  "gh",
  "api",
  `repos/${repository}/commits/${sha}/pulls`,
  "--jq",
  `.[] | select(.state == "open" and .head.sha == "${sha}" and .head.repo.full_name == "${repository}") | [.number, ([.labels[].name] | index("${experimentalLabel}") != null)] | @tsv`,
);
const [pull] = pulls;
const [number, labelled] = pull?.split("\t") ?? [];
refuse(
  pulls.length !== 1 || number === undefined
    ? [`${sha} is not the head of exactly one open pull request of this repository.`]
    : labelled === "true"
      ? []
      : [`Pull request ${number} no longer has the label ${experimentalLabel}.`],
);
const pr = Number(number);
const tarballs = readdirSync(directory).toSorted();
refuse(
  tarballs.join() === "cli.tgz,docs.tgz"
    ? []
    : [`The build holds ${tarballs.join(", ")}, not exactly cli.tgz and docs.tgz.`],
);
const manifests = tarballs.map((name): Readonly<Record<string, unknown>> => {
  const manifest: unknown = JSON.parse(
    capture("tar", "-xzOf", join(directory, name), "package/package.json"),
  );
  return typeof manifest === "object" && manifest !== null ? { ...manifest } : {};
});
refuse(artifactProblems(manifests, { pr, sha }));
setOutputs({ version: String(manifests[0]?.["version"]), pr: String(pr) });
