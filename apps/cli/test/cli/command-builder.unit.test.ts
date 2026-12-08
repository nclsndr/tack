import {
  addressesUser,
  commandPathOf,
  defineCommand,
  helpGroupTitles,
  modeOf,
} from "@tackup/definitions";
import { Effect, Schema } from "effect";
import { describe, expect, expectTypeOf, it } from "vitest";
import { commandSpecs } from "../../src/cli/commands/command-specs.ts";
import { commandDeclarations, declarationOf } from "../../src/cli/commands/declarations.ts";
import type { FlagRequestTag } from "../../src/cli/commands/model.ts";
import { outcomeBuildersOf } from "../../src/cli/envelope/outcomes.ts";
import { operationMap } from "../../src/cli/human/help-map.test-support.ts";
import { routes, views } from "#test/support/views.ts";
import { implement, routesOf } from "../../src/cli/routes/route.ts";

const nameOf = (spec: (typeof commandSpecs)[number]) =>
  commandPathOf(spec.tag, spec.path).join(" ");

describe("the assembled command list", () => {
  it("defines no tag both as a command and as a flag request", () => {
    expectTypeOf<Extract<(typeof commandSpecs)[number]["tag"], FlagRequestTag>>().toBeNever();
  });

  it.each(commandSpecs.map((spec) => [spec.tag, spec] as const))(
    "derives the declaration, route and view of %s from its spec",
    (tag, spec) => {
      expect(commandDeclarations[tag]).toMatchObject({ mode: modeOf(spec.writes) });
      expect(routes[tag]).toBeDefined();
      expect(views[tag]).toBeDefined();
    },
  );

  it("gives the two halves of each pair one mode, and each names the other", () => {
    const paired = commandSpecs.flatMap((spec) => {
      const inverse = "inverse" in spec ? spec.inverse : undefined;
      return inverse === undefined ? [] : [[spec, inverse] as const];
    });
    expect(paired.length).toBeGreaterThan(0);
    for (const [spec, inverse] of paired) {
      const other = commandSpecs.find((candidate) => candidate.tag === inverse);
      expect(other, spec.tag).toMatchObject({ inverse: spec.tag });
      expect(modeOf(other?.writes ?? "nothing"), spec.tag).toBe(modeOf(spec.writes));
    }
  });

  it("shows each built command in the help row and group its spec names", () => {
    for (const spec of commandSpecs) {
      const group = operationMap.find(({ rows }) =>
        rows.some(({ operations }) => operations.includes(nameOf(spec))),
      );
      const row = group?.rows.find(({ operations }) => operations.includes(nameOf(spec)));
      expect(group?.title, spec.tag).toBe(helpGroupTitles[spec.help.row.group]);
      expect(row, spec.tag).toMatchObject({
        usage: spec.help.row.usage,
        summary: spec.help.row.summary,
        mode: modeOf(spec.writes),
      });
    }
  });
});

describe("declarationOf", () => {
  const Result = Schema.Struct({ kind: Schema.Literal("doctor-report") });
  const help = {
    row: { group: "inspect", usage: "demo", summary: "a demo" },
    description: "A demo.",
    examples: [],
  } as const;

  it("declares a path and stability only where the spec does", () => {
    expect(
      declarationOf(
        defineCommand({
          tag: "demo-show",
          owner: "core",
          path: ["demo", "show-all"],
          grammar: {},
          writes: "nothing",
          stable: true,
          payloads: { result: Result },
          help,
        }),
      ),
    ).toEqual({ mode: "read-only", path: ["demo", "show-all"], stable: true, result: Result });
    expect(
      declarationOf(
        defineCommand({
          tag: "demo-show",
          owner: "core",
          grammar: {},
          writes: "nothing",
          payloads: { result: Result },
          help,
        }),
      ),
    ).toEqual({ mode: "read-only", result: Result });
  });
});

describe("outcomeBuildersOf", () => {
  it("fills each declared slot with the fields it is given, led by the slot's kind if it has one", () => {
    const builders = outcomeBuildersOf({
      result: Schema.Struct({ kind: Schema.Literal("demo-result"), count: Schema.Number }),
      applied: Schema.Union([Schema.String, Schema.Number]),
    });
    expect(builders.result({ count: 2 })).toEqual({
      classification: "success",
      diagnostics: [],
      result: { kind: "demo-result", count: 2 },
    });
    expect(builders.applied(3)).toMatchObject({ applied: 3 });
    expect(builders.report({ result: { count: 1 }, applied: "done" })).toMatchObject({
      result: { kind: "demo-result", count: 1 },
      applied: "done",
    });
    expect(Object.keys(builders)).toEqual(["result", "applied", "report"]);
  });
});

describe("routesOf", () => {
  const spec = defineCommand({
    tag: "demo-list",
    owner: "core",
    grammar: {},
    writes: "nothing",
    payloads: { result: Schema.Struct({ kind: Schema.Literal("demo") }) },
    help: {
      row: { group: "inspect", usage: "demo", summary: "a demo" },
      description: "A demo.",
      examples: [],
    },
  });
  const run = () => Effect.die("not run");
  const routeOf = (command: Parameters<typeof routesOf>[0][number]) =>
    Object.values(routesOf([command]))[0];

  it("needs no home and owns nothing unless the implementation says so", () => {
    const route = routeOf(implement(spec, { run }));
    expect(route).not.toHaveProperty("stateless");
    expect(route).not.toHaveProperty("ownsInterruption");
    expect(route?.stateless !== true && route?.needsHome({ _tag: "adapter-list" })).toBe(false);
  });

  it("carries the spec's user target and the implementation's interruption ownership", () => {
    const route = routeOf(
      implement({ ...spec, userTarget: "always" }, { run, ownsInterruption: true }),
    );
    expect(route).toMatchObject({ ownsInterruption: true });
    expect(route?.stateless !== true && route?.needsHome({ _tag: "adapter-list" })).toBe(true);
  });

  it.each([
    [{ selector: { _tag: "user" } }, true],
    [{ selector: { _tag: "all" } }, true],
    [{ selector: { _tag: "project" } }, false],
    [{ namespace: { _tag: "user" } }, true],
    [{ namespace: { _tag: "project" } }, false],
    [{ selector: undefined }, false],
    [{}, false],
  ])(
    "addresses the user target of the request %o when its spec lets a request select it: %s",
    (request, expected) => {
      expect(addressesUser({ userTarget: "selected" }, request)).toBe(expected);
      expect(addressesUser({ userTarget: "always" }, request)).toBe(true);
      expect(addressesUser({}, request)).toBe(false);
    },
  );

  it("gives a stateless implementation no home need, as it reads no state", () => {
    const route = routeOf(implement(spec, { run, stateless: true }));
    expect(route).toMatchObject({ stateless: true });
    expect(route).not.toHaveProperty("needsHome");
  });
});
