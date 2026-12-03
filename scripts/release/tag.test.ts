import { describe, expect, it } from "vitest";
import { bumpOf, tagDecision } from "./tag.ts";

const sha = "2cc0baaa09f41ad3c5a8d2f3f0a1b2c3d4e5f607";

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

describe("bumpOf", () => {
  it("reads a patch from a version with a patch number, and a minor otherwise", () => {
    expect(bumpOf("0.1.1", false)).toBe("patch");
    expect(bumpOf("0.2.0", false)).toBe("minor");
    expect(bumpOf("0.1.1", true)).toBe("minor");
  });
});
