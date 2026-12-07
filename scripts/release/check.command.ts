/**
 * Decides whether the branch may be released, and as which version. `release.yml` runs it; it writes
 * nothing and sets the `version` output.
 *
 * Usage: BUMP=<patch|minor> bun scripts/release/check.command.ts
 */
import { refuse, required, setOutputs } from "../shared/actions.ts";
import { checkout } from "../shared/checkout.ts";
import { nextVersion } from "../version/bump.ts";
import { lockstepProblems, statedVersion } from "../version/lockstep.ts";
import { stateFormatReleaseProblems } from "../version/state-format.ts";
import { isPublishing, openReleaseBranches } from "./github.ts";
import { headCommit, releaseTags, titlesSinceLastTag } from "./history.ts";
import { readBump, releaseProblems } from "./problems.ts";
import { publishedPackages, publishedVersions } from "./registry.ts";

const bump = readBump(required("BUMP"));
const repository = required("GITHUB_REPOSITORY");
const current = statedVersion(checkout);
const target = nextVersion(current, bump);
const published = await Promise.all(publishedPackages.map((name) => publishedVersions(name)));
refuse([
  ...lockstepProblems(checkout),
  ...stateFormatReleaseProblems(target),
  ...releaseProblems({
    bump,
    current,
    target,
    tags: [...releaseTags().keys()],
    published: published.flat(),
    openReleaseBranches: openReleaseBranches(repository),
    publishing: isPublishing(repository),
    titles: titlesSinceLastTag(headCommit()),
  }),
]);
setOutputs({ version: target });
