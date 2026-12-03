/**
 * Decides whether the commit a workflow runs on gets the tag of its version. `release-tag.yml` runs
 * it; it writes nothing and sets the outputs `tag` and `create`, both empty when there is nothing to
 * do.
 *
 * Usage: bun scripts/release/tag.command.ts
 */
import { refuse, required, setOutputs } from "../shared/actions.ts";
import { checkout } from "../shared/checkout.ts";
import { statedVersion } from "../version/lockstep.ts";
import { mergedBranches } from "./github.ts";
import { headCommit, releaseTags, titlesSinceLastTag } from "./history.ts";
import { breakingProblem, releaseBranch } from "./problems.ts";
import { bumpOf, tagDecision } from "./tag.ts";

const repository = required("GITHUB_REPOSITORY");
const event = required("GITHUB_EVENT_NAME");
const head = headCommit();
const version = statedVersion(checkout);
const tags = releaseTags();

/** The merged branches, asked again for a push while GitHub does not know its merge yet. */
const settledBranches = async (attempts: number): Promise<ReadonlyArray<string>> => {
  const branches = mergedBranches(repository, head);
  if (event !== "push" || branches.length > 0 || attempts === 0) return branches;
  await Bun.sleep(5000);
  return settledBranches(attempts - 1);
};
const decision = tagDecision({
  event,
  version,
  head,
  tags,
  releaseMerge: (await settledBranches(5)).includes(releaseBranch(version)),
});
if (decision.kind === "none") {
  console.log(`No tag: ${decision.reason}`);
  setOutputs({ tag: "", create: "" });
} else {
  if (decision.create === true) {
    // Commits may have landed between the version pull request and its merge.
    const breaking = breakingProblem(bumpOf(version, tags.size === 0), titlesSinceLastTag(head));
    refuse(breaking === undefined ? [] : [breaking]);
  }
  setOutputs({ tag: decision.tag, create: decision.create ? "true" : "" });
}
