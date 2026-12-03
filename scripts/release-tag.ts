/**
 * Decides whether the commit a workflow runs on gets the tag of its version. `release-tag.yml` runs
 * it; it writes nothing and sets the outputs `tag` and `create`, both empty when there is nothing to
 * do.
 *
 * Usage: bun scripts/release-tag.ts
 */
import { capture, checkoutVersion, lines, refuse, required, setOutputs } from "./release-cli.ts";
import { subjectsSinceLastTag } from "./release-notes.ts";
import { breakingProblem, releaseBranch, tagDecision } from "./release-rules.ts";

const repository = required("GITHUB_REPOSITORY");
const head = capture("git", "rev-parse", "HEAD");
const version = checkoutVersion();
/** The branches whose merge made `head`; GitHub knows them a moment after the push. */
const mergedBranches = (): ReadonlyArray<string> =>
  lines(
    "gh",
    "api",
    `repos/${repository}/commits/${head}/pulls`,
    "--jq",
    `.[] | select(.merged_at != null and .merge_commit_sha == "${head}" and .head.repo.full_name == "${repository}") | .head.ref`,
  );
const tags = new Map(
  lines("git", "tag", "--list", "v*").map((tag) => [
    tag,
    capture("git", "rev-list", "--max-count=1", tag),
  ]),
);
const event = required("GITHUB_EVENT_NAME");
/** The merged branches, asked again for a push while GitHub does not know its merge yet. */
const settledBranches = async (attempts: number): Promise<ReadonlyArray<string>> => {
  const branches = mergedBranches();
  if (event !== "push" || branches.length > 0 || attempts === 0) return branches;
  await Bun.sleep(5000);
  return settledBranches(attempts - 1);
};
const merges = await settledBranches(5);
const decision = tagDecision({
  event,
  version,
  head,
  tags,
  releaseMerge: merges.includes(releaseBranch(version)),
});
if (decision.kind === "none") {
  console.log(`No tag: ${decision.reason}`);
  setOutputs({ tag: "", create: "" });
} else {
  if (decision.create) {
    // Commits may have landed between the version pull request and its merge.
    const bump = tags.size > 0 && version.endsWith(".0") === false ? "patch" : "minor";
    const breaking = breakingProblem(bump, subjectsSinceLastTag(head));
    refuse(breaking === undefined ? [] : [breaking]);
  }
  setOutputs({ tag: decision.tag, create: decision.create ? "true" : "" });
}
