import { Effect, Schema } from "effect";
import { Argument, Flag } from "effect/cli";
import { describe, expect, it } from "vitest";
import { previewApply } from "./grammar.ts";
import type { HelpRow } from "./help.ts";
import { implementFor } from "./implementation.ts";
import { commandPathOf, defineCommand, defineGroup, type InputOf } from "./spec.ts";
import { modeOf } from "./write-reach.ts";

const row: HelpRow = { group: "set-up", usage: "demo", summary: "a demo command" };
const help = { row, description: "A demo command.", examples: [] };
const Result = Schema.Struct({ kind: Schema.Literal("demo-result"), count: Schema.Number });
const Plan = Schema.Struct({ kind: Schema.Literal("demo-plan") });
const Applied = Schema.Struct({ kind: Schema.Literal("demo-application") });

describe("modeOf", () => {
  it.each([
    ["nothing", "read-only"],
    ["intent", "immediate"],
    ["files", "preview-apply"],
    ["builtin-links", "immediate"],
    ["script", "execute"],
    ["interactive", "conditional"],
    ["receipt", "immediate"],
  ] as const)("gives a command that writes %s the mode %s", (writes, mode) => {
    expect(modeOf(writes)).toBe(mode);
  });
});

describe("commandPathOf", () => {
  it.each([
    ["adapter-enable", undefined, ["adapter", "enable"]],
    ["adapter-list", undefined, ["adapter"]],
    ["profile-apply-bundle", ["profile", "apply-bundle"] as const, ["profile", "apply-bundle"]],
  ] as const)("spells %s as its command path", (tag, path, expected) => {
    expect(commandPathOf(tag, path)).toEqual(expected);
  });
});

describe("defineCommand", () => {
  it("keeps the spec it is given", () => {
    const spec = {
      tag: "demo-list",
      owner: "core",
      grammar: {},
      writes: "nothing",
      payloads: { result: Result },
      help,
    } as const;
    expect(defineCommand(spec)).toBe(spec);
  });

  it("refuses a spec whose write reach disagrees with its grammar or payloads", () => {
    defineCommand({
      tag: "demo-remove",
      owner: "core",
      grammar: { ...previewApply },
      writes: "files",
      payloads: { plan: Plan, applied: Applied },
      help,
    });
    // @ts-expect-error -- A command that writes files previews, so it takes --apply.
    defineCommand({
      tag: "demo-remove",
      owner: "core",
      grammar: {},
      writes: "files",
      payloads: { plan: Plan, applied: Applied },
      help,
    });
    // @ts-expect-error -- A read-only command fills only a result.
    defineCommand({
      tag: "demo-list",
      owner: "core",
      grammar: {},
      writes: "nothing",
      payloads: { result: Result, applied: Applied },
      help,
    });
    // @ts-expect-error -- A command that saves intent writes at once, without --apply.
    defineCommand({
      tag: "demo-set",
      owner: "core",
      grammar: { ...previewApply },
      writes: "intent",
      payloads: { applied: Applied },
      help,
    });
    expect(true).toBe(true);
  });

  it("types the request as the decoded value when the spec decodes its grammar", () => {
    const decoded = defineCommand({
      tag: "demo-show",
      owner: "core",
      grammar: { name: Argument.String("name") },
      decode: ({ name }) => Effect.succeed({ names: [name] }),
      writes: "nothing",
      payloads: { result: Result },
      help,
    });
    const request: InputOf<typeof decoded> = { names: ["a"] };
    expect(request.names).toEqual(["a"]);
  });

  it("gives a command of a group its group's shared flags with its own", () => {
    const group = defineGroup({
      name: "demo",
      owner: "core",
      shared: { project: Flag.String("project") },
    });
    const grouped = defineCommand({
      tag: "demo-show",
      owner: "core",
      group,
      grammar: { name: Argument.String("name") },
      writes: "nothing",
      payloads: { result: Result },
      help,
    });
    const request: InputOf<typeof grouped> = { name: "a", project: "app" };
    expect(request).toEqual({ name: "a", project: "app" });
    expect(grouped.group).toBe(group);
  });
});

describe("implementFor", () => {
  it("pairs a spec with its implementation", () => {
    const spec = defineCommand({
      tag: "demo-list",
      owner: "core",
      grammar: {},
      writes: "nothing",
      payloads: { result: Result },
      help,
    });
    const run = () => Effect.succeed("done");
    const implement = implementFor<{
      stateOptions: undefined;
      outcome: string;
      built: string;
      failure: never;
      services: never;
      envelope: undefined;
      style: undefined;
    }>();
    expect(implement(spec, { run })).toEqual({ spec, implementation: { run } });
  });
});
