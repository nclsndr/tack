import { describe, expect, it } from "vitest";
import { type BuildEvidence, decideExperimental } from "./experimental.ts";

const sha = "2cc0baaa09f41ad3c5a8d2f3f0a1b2c3d4e5f607";
const version = "0.1.1-exp.pr140.g2cc0baa";
const manifest = { version, publishConfig: { access: "public" } };
const pull = {
  number: 140,
  state: "open",
  headSha: sha,
  headRepository: "nclsndr/tack",
  labels: ["docs", "publish-experimental"],
};
const evidence: BuildEvidence = {
  repository: "nclsndr/tack",
  run: {
    path: ".github/workflows/experimental-build.yml",
    event: "pull_request",
    conclusion: "success",
    headRepository: "nclsndr/tack",
    headSha: sha,
  },
  pulls: [pull],
  files: ["cli.tgz", "docs.tgz"],
  manifests: [
    { ...manifest, name: "@tackup/cli" },
    { ...manifest, name: "@tackup/docs" },
  ],
};
const each = (change: Readonly<Record<string, unknown>>) =>
  evidence.manifests.map((item) => ({ ...item, ...change }));

describe("decideExperimental", () => {
  it("allows the build of a labelled pull request, at its version", () => {
    expect(decideExperimental(evidence)).toEqual({ allowed: true, pr: 140, version });
  });

  it.each<[string, Partial<BuildEvidence>, string]>([
    ["a fork", { run: { ...evidence.run, headRepository: "evil/tack" } }, "fork"],
    [
      "another workflow",
      { run: { ...evidence.run, path: ".github/workflows/evil.yml" } },
      "experimental-build.yml",
    ],
    ["another event", { run: { ...evidence.run, event: "push" } }, "pull request"],
    ["a failed build", { run: { ...evidence.run, conclusion: "failure" } }, "did not succeed"],
    ["a commit without a pull request", { pulls: [] }, "exactly one open pull request"],
    [
      "a commit that is no longer the head",
      { pulls: [{ ...pull, headSha: "0".repeat(40) }] },
      "exactly one",
    ],
    ["a closed pull request", { pulls: [{ ...pull, state: "closed" }] }, "exactly one"],
    [
      "a pull request from a fork",
      { pulls: [{ ...pull, headRepository: "evil/tack" }] },
      "exactly one",
    ],
    ["two pull requests with one head", { pulls: [pull, { ...pull, number: 141 }] }, "exactly one"],
    ["a removed label", { pulls: [{ ...pull, labels: ["docs"] }] }, "no longer has the label"],
    ["an extra file", { files: ["cli.tgz", "docs.tgz", "x.sh"] }, "exactly cli.tgz and docs.tgz"],
    ["a missing package", { manifests: evidence.manifests.slice(0, 1) }, "exactly @tackup/cli"],
    ["another package", { manifests: each({ name: "@evil/cli" }) }, "exactly @tackup/cli"],
    [
      "another pull request's version",
      { manifests: each({ version: "0.1.1-exp.pr9.g2cc0baa" }) },
      "version",
    ],
    [
      "another commit's version",
      { manifests: each({ version: "0.1.1-exp.pr140.g0000000" }) },
      "version",
    ],
    ["a plain version", { manifests: each({ version: "0.1.1" }) }, "version"],
    [
      "versions that differ",
      {
        manifests: [
          { ...evidence.manifests[0], version: "0.1.2-exp.pr140.g2cc0baa" },
          ...evidence.manifests.slice(1),
        ],
      },
      "version",
    ],
    [
      "a dist-tag in publishConfig",
      { manifests: each({ publishConfig: { access: "public", tag: "latest" } }) },
      "publishConfig",
    ],
    [
      "an install script",
      { manifests: each({ scripts: { postinstall: "x" } }) },
      "declares scripts",
    ],
  ])("refuses %s", (_, change, message) => {
    const decision = decideExperimental({ ...evidence, ...change });
    expect(decision.allowed).toBe(false);
    expect(decision.allowed === false ? decision.problems.join("\n") : "").toContain(message);
  });
});
