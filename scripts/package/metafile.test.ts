import { describe, expect, it } from "vitest";
import { effectFaults, externalPackagesOf, inlinedPackages, packageOf } from "./metafile.ts";

/** One build's metafile: the modules each output file holds, all of them kept. */
const bundleOf = (outputs: Readonly<Record<string, ReadonlyArray<string>>>) => ({
  outputs: Object.fromEntries(
    Object.entries(outputs).map(([output, inputs]) => [
      output,
      { inputs: Object.fromEntries(inputs.map((input) => [input, { bytesInOutput: 1 }])) },
    ]),
  ),
});
const effect = "node_modules/.bun/effect@4.1.5/node_modules/effect";

describe("inlinedPackages", () => {
  it("names the directory of each npm package a build inlines, once", () => {
    expect(
      inlinedPackages([
        bundleOf({
          "main.js": ["apps/cli/src/main.ts", `${effect}/dist/Effect.js`],
          "chunk.js": [
            `${effect}/dist/Layer.js`,
            "node_modules/.bun/@babel+parser@7.29.9/node_modules/@babel/parser/lib/index.js",
          ],
        }),
        bundleOf({ "script.js": ["packages/core/src/script-api.ts"] }),
      ]),
    ).toEqual(["node_modules/.bun/@babel+parser@7.29.9/node_modules/@babel/parser", effect]);
  });

  it("leaves out a package whose code the build dropped", () => {
    const dropped = {
      outputs: { "main.js": { inputs: { [`${effect}/a.js`]: { bytesInOutput: 0 } } } },
    };
    expect(inlinedPackages([dropped])).toEqual([]);
  });
});

describe("effectFaults", () => {
  it("accepts one copy of each Effect module, whichever chunk holds it", () => {
    expect(
      effectFaults([
        bundleOf({
          "main.js": [`${effect}/dist/Effect.js`],
          "chunk.js": [`${effect}/dist/Layer.js`, "packages/extension-docs/src/index.ts"],
        }),
        bundleOf({ "script.js": ["packages/core/src/script-api.ts"] }),
      ]),
    ).toEqual([]);
  });

  it("refuses a module that two outputs hold, in one build or across builds", () => {
    const main = [`${effect}/dist/Effect.js`];
    const fault = [`${effect}/dist/Effect.js is in main.js and docs.js.`];
    expect(effectFaults([bundleOf({ "main.js": main, "docs.js": main })])).toEqual(fault);
    expect(effectFaults([bundleOf({ "main.js": main }), bundleOf({ "docs.js": main })])).toEqual(
      fault,
    );
  });

  it("refuses a second Effect package, even when it shares no module with the first", () => {
    const other = "node_modules/.bun/effect@4.2.0/node_modules/effect";
    expect(
      effectFaults([
        bundleOf({ "main.js": [`${effect}/dist/Effect.js`, `${other}/dist/Layer.js`] }),
      ]),
    ).toEqual([`Two copies of effect are inlined: ${effect} and ${other}.`]);
  });

  it("refuses builds that inline no Effect, which prove nothing", () => {
    expect(effectFaults([bundleOf({ "main.js": ["node_modules/effect-like/index.js"] })])).toEqual([
      "No build inlines effect.",
    ]);
  });
});

describe("externalPackagesOf", () => {
  const importing = (...paths: ReadonlyArray<string>) => ({
    outputs: {
      "main.js": {
        imports: paths.map((path) => ({ path, kind: "import-statement" as const, external: true })),
      },
    },
  });

  it("names each package left external, and none of Node's own modules", () => {
    expect(
      externalPackagesOf(importing("node:fs", "path", "effect/Schema", "@rspack/core/dist/x.js")),
    ).toEqual(["effect", "@rspack/core"]);
  });

  it("ignores what the build inlined", () => {
    expect(
      externalPackagesOf({
        outputs: { "main.js": { imports: [{ path: "chunk.js", kind: "import-statement" }] } },
      }),
    ).toEqual([]);
  });
});

describe("packageOf", () => {
  it("keeps a scope and drops a path inside the package", () => {
    expect(packageOf("@tackup/docs/engine")).toBe("@tackup/docs");
    expect(packageOf("picomatch")).toBe("picomatch");
  });
});
