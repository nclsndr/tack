import { describe, expect, it } from "@effect/vitest";
import { declarationResourceKeys } from "../sources/source-schema.ts";
import {
  deliveryVerb,
  dependencyTargetKinds,
  harnessKinds,
  isHarnessKind,
  isLinkableKind,
  isSelectableKind,
  linkableKinds,
  ResourceKindSchema,
  resourceKinds,
  selectableKinds,
} from "./kinds.ts";

describe("resource kind table", () => {
  it("derives each set of kinds in catalog order", () => {
    expect(selectableKinds).toEqual(["skill", "agent", "hook"]);
    expect(linkableKinds).toEqual(["skill", "agent"]);
    expect(harnessKinds).toEqual(["skill", "agent", "hook"]);
    expect(dependencyTargetKinds).toEqual(["skill", "agent"]);
  });

  it("delivers only kinds that a namespace can select", () => {
    expect(harnessKinds.every(isSelectableKind)).toBe(true);
  });

  it("answers each guard from the same row as the derived set", () => {
    for (const kind of ResourceKindSchema.literals) {
      expect(isSelectableKind(kind), kind).toBe(selectableKinds.some((each) => each === kind));
      expect(isLinkableKind(kind), kind).toBe(linkableKinds.some((each) => each === kind));
      expect(isHarnessKind(kind), kind).toBe(harnessKinds.some((each) => each === kind));
    }
  });

  it("links the files of a linkable kind and writes a hook as entries, opt-in by default", () => {
    expect(harnessKinds.map((kind) => [kind, deliveryVerb(kind)])).toEqual([
      ["skill", "link"],
      ["agent", "link"],
      ["hook", "write"],
    ]);
    expect(
      ResourceKindSchema.literals.filter(
        (kind) => resourceKinds[kind].defaultActivation === "opt-in",
      ),
    ).toEqual(["hook"]);
  });

  it("names every tack.yaml resource key once, in catalog order", () => {
    const keys = ResourceKindSchema.literals.map((kind) => resourceKinds[kind].declarationKey);
    expect(keys).toEqual(declarationResourceKeys);
  });

  it("keeps a skill or docs resource in a directory and every other kind in one file", () => {
    expect(
      Object.fromEntries(
        ResourceKindSchema.literals.map((kind) => [kind, resourceKinds[kind].entryType]),
      ),
    ).toEqual({
      skill: "directory",
      agent: "file",
      hook: "file",
      script: "file",
      docs: "directory",
    });
  });

  it("imports only skills", () => {
    expect(ResourceKindSchema.literals.filter((kind) => resourceKinds[kind].importable)).toEqual([
      "skill",
    ]);
  });
});
