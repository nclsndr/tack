/**
 * Prints the version of an Experimental build of a pull request. `experimental-build.yml` runs it.
 *
 * Usage: PR_NUMBER=<number> HEAD_SHA=<full hash> bun scripts/experimental-version.ts
 */
import { checkoutVersion, required } from "./release-cli.ts";
import { experimentalVersion } from "./release-rules.ts";

console.log(
  experimentalVersion(checkoutVersion(), Number(required("PR_NUMBER")), required("HEAD_SHA")),
);
