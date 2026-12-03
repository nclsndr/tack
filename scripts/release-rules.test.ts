import { describe, expect, it } from "vitest";
import {
  artifactProblems,
  breakingProblem,
  experimentalVersion,
  experimentalVersionPattern,
  releaseProblems,
  tagDecision,
  type ReleaseFacts,
} from "./release-rules.ts";
import { releaseNotes } from "./release-notes.ts";

const sha = "2cc0baaa09f41ad3c5a8d2f3f0a1b2c3d4e5f607";

describe("experimentalVersion", () => {
  it("marks the next patch with the pull request and the head commit", () => {
    expect(experimentalVersion("0.1.0", 140, sha)).toBe("0.1.1-exp.pr140.g2cc0baa");
  });

  it("stays a valid identifier when the short commit is all digits with a leading zero", () => {
    expect(experimentalVersion("0.1.9", 7, "0123456789".repeat(4))).toBe("0.1.10-exp.pr7.g0123456");
  });

  it("refuses a number or a commit it cannot stamp", () => {
    expect(() => experimentalVersion("0.1.0", 0, sha)).toThrow("pull request");
    expect(() => experimentalVersion("0.1.0", 140, "2cc0ba")).toThrow("commit");
    expect(() => experimentalVersion("0.1.0", 140, sha.toUpperCase())).toThrow("commit");
  });

  it("matches only what its pattern accepts", () => {
    expect(experimentalVersionPattern.test(experimentalVersion("0.1.0", 140, sha))).toBe(true);
    for (const version of [
      "0.1.1",
      "0.1.1-exp",
      "0.1.1-exp.pr140.gXYZ1234",
      "0.1.1-alpha.pr1.g2cc0baa",
      "1.0.0-exp.pr1.g2cc0baa",
    ])
      expect(experimentalVersionPattern.test(version), version).toBe(false);
  });
});

const facts: ReleaseFacts = {
  bump: "patch",
  current: "0.1.0",
  target: "0.1.1",
  tags: ["v0.1.0"],
  published: ["0.0.0", "0.1.0"],
  openReleaseBranches: [],
  publishing: false,
  subjects: ["fix(cli): keep links", "docs: say more"],
};

describe("releaseProblems", () => {
  it("accepts a bump with nothing in the way", () => {
    expect(releaseProblems(facts)).toEqual([]);
  });

  it.each<[string, Partial<ReleaseFacts>, string]>([
    ["the target tag exists", { tags: ["v0.1.0", "v0.1.1"] }, "v0.1.1 already exists"],
    ["npm has the version", { published: ["0.1.1"] }, "already on npm"],
    [
      "another release PR is open",
      { openReleaseBranches: ["chore/release-v0.1.2"] },
      "open release pull request",
    ],
    ["a publish run is in progress", { publishing: true }, "publish run"],
    ["the branch's version was never tagged", { tags: [] }, "v0.1.0 has no tag"],
    ["a patch would hide a breaking change", { subjects: ["feat(cli)!: drop a flag"] }, "breaking"],
    ["current is asked again", { bump: "current", target: "0.1.0" }, "only for the first release"],
  ])("refuses when %s", (_, change, message) => {
    expect(releaseProblems({ ...facts, ...change }).join("\n")).toContain(message);
  });

  it("reuses an open pull request for the same version", () => {
    expect(releaseProblems({ ...facts, openReleaseBranches: ["chore/release-v0.1.1"] })).toEqual(
      [],
    );
  });

  it("lets a breaking change through a minor bump", () => {
    expect(
      releaseProblems({
        ...facts,
        bump: "minor",
        target: "0.2.0",
        subjects: ["feat(cli)!: drop a flag"],
      }),
    ).toEqual([]);
  });

  it("accepts the first release of the version the manifests state", () => {
    expect(
      releaseProblems({
        ...facts,
        bump: "current",
        target: "0.1.0",
        tags: [],
        published: ["0.0.0"],
      }),
    ).toEqual([]);
  });
});

describe("breakingProblem", () => {
  it("reports the first breaking subject under a patch, not a lookalike", () => {
    expect(breakingProblem("patch", ["docs: say no!", "feat!: drop a flag"])).toContain(
      "feat!: drop a flag",
    );
    expect(breakingProblem("patch", ["docs: say no!"])).toBeUndefined();
    expect(breakingProblem("minor", ["feat!: drop a flag"])).toBeUndefined();
  });
});

describe("tagDecision", () => {
  const push = {
    event: "push",
    version: "0.1.1",
    head: sha,
    tags: new Map([["v0.1.0", "a".repeat(40)]]),
    releaseMerge: true,
  } as const;

  it("tags the merged release commit", () => {
    expect(tagDecision(push)).toEqual({ kind: "tag", tag: "v0.1.1", create: true });
  });

  it("starts the publish again for a commit that is already tagged", () => {
    const tags = new Map([["v0.1.1", sha]]);
    expect(tagDecision({ ...push, tags })).toEqual({ kind: "tag", tag: "v0.1.1", create: false });
  });

  it("does nothing for a push that is not a release merge, or a tag on another commit", () => {
    expect(tagDecision({ ...push, releaseMerge: false }).kind).toBe("none");
    expect(tagDecision({ ...push, tags: new Map([["v0.1.1", "b".repeat(40)]]) }).kind).toBe("none");
  });

  it("tags by hand for the first release only", () => {
    expect(
      tagDecision({
        ...push,
        event: "workflow_dispatch",
        version: "0.1.0",
        tags: new Map(),
        releaseMerge: false,
      }),
    ).toEqual({ kind: "tag", tag: "v0.1.0", create: true });
    expect(tagDecision({ ...push, event: "workflow_dispatch" }).kind).toBe("none");
  });
});

describe("artifactProblems", () => {
  const version = "0.1.1-exp.pr140.g2cc0baa";
  const manifests = [
    { name: "@tackup/cli", version, publishConfig: { access: "public" } },
    { name: "@tackup/docs", version, publishConfig: { access: "public" } },
  ];
  const run = { pr: 140, sha };

  it("accepts the two packages at the pull request's version", () => {
    expect(artifactProblems(manifests, run)).toEqual([]);
  });

  it.each<[string, Array<Record<string, unknown>>, string]>([
    ["another package", [{ ...manifests[0], name: "@evil/cli" }, manifests[1] ?? {}], "exactly"],
    ["a missing package", [manifests[0] ?? {}], "exactly"],
    [
      "another pull request's version",
      manifests.map((item) => ({ ...item, version: "0.1.1-exp.pr9.g2cc0baa" })),
      "version",
    ],
    [
      "another commit's version",
      manifests.map((item) => ({ ...item, version: "0.1.1-exp.pr140.g0000000" })),
      "version",
    ],
    ["a plain version", manifests.map((item) => ({ ...item, version: "0.1.1" })), "version"],
    [
      "versions that differ",
      [{ ...manifests[0], version: "0.1.2-exp.pr140.g2cc0baa" }, manifests[1] ?? {}],
      "version",
    ],
    [
      "a dist-tag in publishConfig",
      manifests.map((item) => ({ ...item, publishConfig: { access: "public", tag: "latest" } })),
      "publishConfig",
    ],
    [
      "an install script",
      manifests.map((item) => ({ ...item, scripts: { postinstall: "x" } })),
      "scripts",
    ],
  ])("refuses %s", (_, found, message) => {
    expect(artifactProblems(found, run).join("\n")).toContain(message);
  });
});

describe("releaseNotes", () => {
  it("groups titles under Breaking, Features and Fixes and leaves the rest out", () => {
    expect(
      releaseNotes([
        "feat(cli)!: remove a flag (#3)",
        "feat(docs): review a page (#2)",
        "fix: keep links (#1)",
        "docs: say more",
        "chore(release): v0.1.1",
        "not conventional",
      ]),
    ).toBe(
      [
        "## Breaking",
        "",
        "- **cli**: remove a flag (#3)",
        "",
        "## Features",
        "",
        "- **docs**: review a page (#2)",
        "",
        "## Fixes",
        "",
        "- keep links (#1)",
        "",
      ].join("\n"),
    );
  });

  it("says so when no commit changes what users see", () => {
    expect(releaseNotes(["ci: run less", "docs: say more"])).toBe("No user-facing changes.\n");
  });
});
