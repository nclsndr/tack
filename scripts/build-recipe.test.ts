import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildCommit,
  effectFaults,
  inlinedPackages,
  isShippedFile,
  type Lockfile,
  lockedVersion,
  runtimeDependencies,
  testSwitchFaults,
} from "./build-recipe.ts";

const checkout = dirname(import.meta.dirname);
const refusal = "Set TACK_BUILD_COMMIT to the exported commit's 7–40 character hash.";

const roots: Array<string> = [];
afterEach(() => {
  roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true }));
});
const temporaryRoot = () => {
  const root = mkdtempSync(join(tmpdir(), "tack-build-recipe-"));
  roots.push(root);
  return root;
};

describe("buildCommit", () => {
  it("stamps the override when it is a 7 to 40 character hexadecimal hash", () => {
    expect(buildCommit(checkout, { TACK_BUILD_COMMIT: "abcdef0" })).toBe("abcdef0");
    expect(buildCommit(checkout, { TACK_BUILD_COMMIT: "a".repeat(40) })).toBe("a".repeat(40));
  });

  it("refuses an empty, short, long or non-hexadecimal override", () => {
    for (const stamp of ["", "abcdef", "a".repeat(41), "ABCDEF0", "not-a-hash"])
      expect(() => buildCommit(checkout, { TACK_BUILD_COMMIT: stamp })).toThrow(refusal);
  });

  // An exported checkout has no `.git`, so the history is built here.
  it("abbreviates HEAD to 12 characters without an override", () => {
    const repository = temporaryRoot();
    const git = (...args: ReadonlyArray<string>) =>
      execFileSync(
        "git",
        ["-C", repository, "-c", "user.name=Ada", "-c", "user.email=ada@example.com", ...args],
        { encoding: "utf8" },
      ).trim();
    git("init", "--quiet");
    git("commit", "--quiet", "--allow-empty", "--message", "start");
    const head = git("rev-parse", "HEAD");

    expect(buildCommit(repository, {})).toBe(head.slice(0, 12));
  });

  it("refuses a folder that has no Git history and no override", () => {
    expect(() => buildCommit(temporaryRoot(), {})).toThrow(refusal);
  });
});

describe("isShippedFile", () => {
  it("leaves tests and test helpers behind", () => {
    for (const path of [
      "/src/routes.test.ts",
      "/src/editor.browser.test.ts",
      "/src/view.test.tsx",
      "/src/loader.test.mjs",
      "/src/react.test-support.ts",
      "/src/react.test-support.test.ts",
    ])
      expect(isShippedFile(path), path).toBe(false);
  });

  it("ships production source and the folders that hold it", () => {
    for (const path of ["/src", "/src/routes.ts", "/src/test-data.json", "/src/testing.ts"])
      expect(isShippedFile(path), path).toBe(true);
  });
});

describe("lockedVersion", () => {
  const lockfile = {
    packages: {
      yaml: ["yaml@2.8.3", "", {}, "sha512-a"],
      "@tackup/reader/yaml": ["yaml@2.9.1", "", {}, "sha512-b"],
      "@babel/parser": ["@babel/parser@7.29.9", "", {}, "sha512-c"],
    },
  } satisfies Lockfile;

  it("pins the workspace's own entry before the hoisted one", () => {
    expect(lockedVersion(lockfile, "@tackup/reader", "yaml", "2.9.1")).toBe("2.9.1");
    expect(lockedVersion(lockfile, "@tackup/cli", "yaml", "2.8.3")).toBe("2.8.3");
    expect(lockedVersion(lockfile, "@tackup/cli", "@babel/parser", "7.29.9")).toBe("7.29.9");
  });

  it("refuses an install that differs from the lockfile, naming both versions", () => {
    expect(() => lockedVersion(lockfile, "@tackup/reader", "yaml", "2.8.3")).toThrow(
      "yaml 2.8.3 is installed for @tackup/reader, but bun.lock pins 2.9.1. Run bun install --frozen-lockfile.",
    );
  });

  it("refuses a dependency the lockfile does not resolve", () => {
    expect(() => lockedVersion(lockfile, "@tackup/cli", "zod", "4.6.7")).toThrow(
      "bun.lock resolves no zod for @tackup/cli. Run bun install.",
    );
  });
});

describe("runtimeDependencies", () => {
  it("names none when the manifest lists none", () => {
    expect(runtimeDependencies({ name: "@tackup/cli", dependencies: {} })).toEqual([]);
    expect(runtimeDependencies({ devDependencies: { esbuild: "0.25.12" } })).toEqual([]);
  });

  it.each([
    { dependencies: { effect: "4.1.5" } },
    { optionalDependencies: { effect: "4.1.5" } },
    { peerDependencies: { effect: "4.1.5" } },
    { bundleDependencies: ["effect"] },
    { bundledDependencies: ["effect"] },
  ])("names what an install of %j brings", (manifest) => {
    expect(runtimeDependencies(manifest)).toEqual(["effect"]);
  });
});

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

describe("the package build", () => {
  it("fails before writing anything when the commit stamp is empty or invalid", () => {
    for (const stamp of ["", "not-a-hash"]) {
      const output = join(temporaryRoot(), "package");
      const built = spawnSync(
        process.execPath,
        [join(checkout, "scripts/build-package.ts"), output],
        {
          cwd: checkout,
          env: { ...process.env, TACK_BUILD_COMMIT: stamp },
          encoding: "utf8",
        },
      );

      expect(built.status, built.stdout + built.stderr).not.toBe(0);
      expect(built.stderr).toContain(refusal);
      expect(existsSync(output)).toBe(false);
    }
  });
});

describe("testSwitchFaults", () => {
  const files = { "dist/main.js": "const a = 1;", "dist/chunk.js": 'env["TACK_IMPORT_CRASH_AT"]' };

  it("names each file that still holds a switch only tests set", () => {
    expect(
      testSwitchFaults(files, ["TACK_IMPORT_CRASH_AT", "TACK_IMPORT_FIXTURE_REMOTES"]),
    ).toEqual(["dist/chunk.js holds TACK_IMPORT_CRASH_AT, a switch only tests set."]);
  });

  it("finds nothing in files without a switch, and refuses to check for none", () => {
    expect(testSwitchFaults({ "dist/main.js": "" }, ["TACK_IMPORT_CRASH_AT"])).toEqual([]);
    expect(testSwitchFaults(files, [])).toEqual([
      "No test switch is named, so nothing is checked.",
    ]);
  });
});
