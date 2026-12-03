/**
 * Says which CI jobs a pull request needs. CI's `changes` job runs it and passes the answers to the
 * other jobs as its `suite` and `gates` outputs.
 */
import { setOutputs } from "../shared/actions.ts";
import { changedPaths, needsGates, needsSuite } from "./scope.ts";

const event = process.env["GITHUB_EVENT_NAME"];
const paths = event === "pull_request" ? changedPaths(process.cwd()) : undefined;
const suite = paths === undefined || needsSuite(paths);
const gates = paths === undefined || needsGates(paths);
console.log(
  paths === undefined
    ? `Event ${event ?? "(none)"} without a pull request merge commit: every job runs.`
    : `The pull request changes ${paths.length} file(s): ${
        suite === false
          ? "only guidance documents, so the suite and the gates are skipped"
          : gates === false
            ? "only evals/, apps/website/ and guidance documents, so the gates are skipped"
            : "every job runs"
      }.`,
);
setOutputs({ suite: String(suite), gates: String(gates) });
