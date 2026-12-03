/**
 * Prints the version of an Experimental build of a pull request. `experimental-build.yml` runs it.
 *
 * Usage: PR_NUMBER=<number> HEAD_SHA=<full hash> bun scripts/release/experimental-version.command.ts
 */
import { required } from "../shared/actions.ts";
import { checkout } from "../shared/checkout.ts";
import { experimentalVersion } from "../version/experimental.ts";
import { statedVersion } from "../version/lockstep.ts";

console.log(
  experimentalVersion(statedVersion(checkout), Number(required("PR_NUMBER")), required("HEAD_SHA")),
);
