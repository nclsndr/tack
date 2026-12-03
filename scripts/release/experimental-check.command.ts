/**
 * Decides whether a finished `experimental-build.yml` run may publish. `publish.yml` runs it from the
 * default branch, so it never runs the pull request's code: it reads GitHub's own record of the run
 * and the manifests inside the two tarballs. It writes nothing and sets `version` and `pr`.
 *
 * Usage: RUN_ID=<id> TARBALLS=<directory of cli.tgz and docs.tgz> bun scripts/release/experimental-check.command.ts
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { refuse, required, setOutputs } from "../shared/actions.ts";
import { record } from "../shared/json.ts";
import { run } from "../shared/process.ts";
import { decideExperimental } from "./experimental.ts";
import { readBuildRun, readPulls } from "./github.ts";

const repository = required("GITHUB_REPOSITORY");
const id = required("RUN_ID");
if (/^\d+$/.test(id) === false) throw new Error("RUN_ID is not a number.");
const directory = required("TARBALLS");
const buildRun = readBuildRun(repository, id);
const files = readdirSync(directory).toSorted();
const decision = decideExperimental({
  repository,
  run: buildRun,
  pulls: readPulls(repository, buildRun.headSha),
  files,
  manifests: files
    .filter((name) => name.endsWith(".tgz"))
    .map((name) =>
      record(JSON.parse(run("tar", ["-xzOf", join(directory, name), "package/package.json"]))),
    ),
});
if (decision.allowed === false) refuse(decision.problems);
else setOutputs({ version: decision.version, pr: String(decision.pr) });
