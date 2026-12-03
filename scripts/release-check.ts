/**
 * Decides whether the branch may be released, and as which version. `release.yml` runs it; it
 * writes nothing and sets the `version` output.
 *
 * Usage: BUMP=<current|patch|minor> bun scripts/release-check.ts
 */
import { publishedVersions } from "./registry.ts";
import { capture, checkoutVersion, lines, refuse, required, setOutputs } from "./release-cli.ts";
import { subjectsSinceLastTag } from "./release-notes.ts";
import { isBump, releaseBranchPattern, releaseProblems } from "./release-rules.ts";
import { lockstepProblems, nextVersion } from "./version-lockstep.ts";
import { join } from "node:path";

const request = required("BUMP").split(" ")[0] ?? "";
if (isBump(request) === false) throw new Error(`"${request}" is not current, patch or minor.`);
const repository = required("GITHUB_REPOSITORY");
const current = checkoutVersion();
const target = request === "current" ? current : nextVersion(current, request);
const published = await Promise.all(
  ["@tackup/cli", "@tackup/docs"].map((name) => publishedVersions(name)),
);
const openReleaseBranches = lines(
  "gh",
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
).filter((branch) => releaseBranchPattern.test(branch));
const unfinished = lines(
  "gh",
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
  '.[] | select(.status != "completed") | .status',
);
refuse([
  ...lockstepProblems(join(import.meta.dirname, "..")),
  ...releaseProblems({
    bump: request,
    current,
    target,
    tags: lines("git", "tag", "--list", "v*"),
    published: published.flat(),
    openReleaseBranches,
    publishing: unfinished.length > 0,
    subjects: subjectsSinceLastTag(capture("git", "rev-parse", "HEAD")),
  }),
]);
setOutputs({ version: target });
