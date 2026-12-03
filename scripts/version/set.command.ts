#!/usr/bin/env bun
/**
 * Sets the one repository version by hand: `bun run version:set <0.y.z | patch | minor>`.
 * It edits the manifests, refreshes `bun.lock`, checks the result, and never commits.
 */
import { checkout } from "../shared/checkout.ts";
import { run } from "../shared/process.ts";
import { nextVersion } from "./bump.ts";
import { lockstepProblems, setManifestVersions, statedVersion } from "./lockstep.ts";

const [request, ...rest] = process.argv.slice(2);
if (request === undefined || rest.length > 0) {
  console.error("Usage: bun run version:set <0.y.z | patch | minor>");
  process.exit(2);
}
const current = statedVersion(checkout);
const version = nextVersion(current, request);
setManifestVersions(checkout, version);
run(process.execPath, ["install", "--lockfile-only"]);
const problems = lockstepProblems(checkout);
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`Version ${current} -> ${version}. Review the diff and commit it.`);
