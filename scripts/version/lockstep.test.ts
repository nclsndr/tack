import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  lockPath,
  lockstepProblems,
  manifestPaths,
  setManifestVersions,
  statedVersion,
} from "./lockstep.ts";

const roots: Array<string> = [];
afterEach(() => {
  roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true }));
});

const names: Readonly<Record<string, string>> = {
  "package.json": "tack",
  "apps/cli/package.json": "@tackup/cli",
  "packages/core/package.json": "@tackup/core",
  "packages/definitions/package.json": "@tackup/definitions",
  "packages/extension-docs/package.json": "@tackup/extension-docs",
  "packages/extension-scripts/package.json": "@tackup/extension-scripts",
  "packages/reader/package.json": "@tackup/reader",
};

type Versions = Readonly<Record<string, string | undefined>>;

/** Writes a repository fixture whose manifests and lock carry the given versions. */
const fixture = (manifests: Versions, lock: Versions = manifests) => {
  const root = mkdtempSync(join(tmpdir(), "tack-lockstep-test-"));
  roots.push(root);
  for (const path of manifestPaths) {
    const version = manifests[path];
    mkdirSync(join(root, dirname(path)), { recursive: true });
    writeFileSync(
      join(root, path),
      `${JSON.stringify(
        { name: names[path], ...(version === undefined ? {} : { version }), private: true },
        null,
        2,
      )}\n`,
    );
  }
  const entry = (path: string, version: string | undefined) =>
    `    ${JSON.stringify(dirname(path) === "." ? "" : dirname(path))}: {\n      "name": ${JSON.stringify(names[path])},\n${
      path === "package.json" || version === undefined
        ? ""
        : `      "version": ${JSON.stringify(version)},\n`
    }    },\n`;
  writeFileSync(
    join(root, lockPath),
    `{\n  "lockfileVersion": 1,\n  "workspaces": {\n${manifestPaths
      .map((path) => entry(path, lock[path]))
      .join("")}  },\n}\n`,
  );
  return root;
};

const uniform = (version: string): Versions =>
  Object.fromEntries(manifestPaths.map((path) => [path, version]));

describe("version lockstep check", () => {
  it("accepts agreeing manifests and lock", () => {
    expect(lockstepProblems(fixture(uniform("0.3.7")))).toEqual([]);
  });

  it("fails and names the package whose manifest differs", () => {
    const problems = lockstepProblems(
      fixture({ ...uniform("0.2.0"), "packages/core/package.json": "0.2.1" }),
    );
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain("packages/core/package.json");
    expect(problems[0]).toContain("@tackup/core");
    expect(problems[0]).toContain("0.2.1");
    expect(problems[0]).toContain("0.2.0");
  });

  it("fails when a manifest has no version, including the root", () => {
    const problems = lockstepProblems(
      fixture({ ...uniform("0.2.0"), "package.json": undefined }, uniform("0.2.0")),
    );
    expect(problems.join("\n")).toContain("package.json");
    expect(problems.join("\n")).toContain("no version");
  });

  it("fails on a stale workspace version in bun.lock, which a frozen install accepts", () => {
    const problems = lockstepProblems(
      fixture(uniform("0.2.0"), { ...uniform("0.2.0"), "apps/cli/package.json": "0.1.0" }),
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(lockPath);
    expect(problems[0]).toContain("apps/cli");
    expect(problems[0]).toContain("@tackup/cli");
    expect(problems[0]).toContain("0.1.0");
    expect(problems[0]).toContain("0.2.0");
  });

  it("fails when bun.lock lacks a workspace's version", () => {
    const problems = lockstepProblems(
      fixture(uniform("0.2.0"), { ...uniform("0.2.0"), "packages/reader/package.json": undefined }),
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("packages/reader");
  });

  it("fails on anything that is not a plain 0.y.z version", () => {
    for (const version of ["1.0.0", "0.1", "0.1.0-alpha.1", "0.1.0+gfec4c8e", "v0.1.0", "0.01.0"]) {
      const problems = lockstepProblems(fixture(uniform(version)));
      expect(problems.length, version).toBeGreaterThan(0);
      expect(problems[0], version).toContain("0.y.z");
    }
  });
});

describe("setManifestVersions", () => {
  it("writes one version into every manifest, adds a missing root version, and changes nothing else", () => {
    const root = fixture({ ...uniform("0.1.0"), "package.json": undefined }, uniform("0.1.0"));
    const read = (path: string): { version?: string } & Record<string, unknown> =>
      JSON.parse(readFileSync(join(root, path), "utf8"));
    const before = Object.fromEntries(manifestPaths.map((path) => [path, read(path)]));
    setManifestVersions(root, "0.2.0");
    for (const path of manifestPaths) {
      const { version, ...rest } = read(path);
      const { version: _previous, ...restBefore } = before[path] ?? {};
      expect(version, path).toBe("0.2.0");
      expect(rest, path).toEqual(restBefore);
    }
  });

  it("is idempotent and keeps a real manifest byte-identical when the version is unchanged", () => {
    const root = fixture(uniform("0.1.0"));
    const once = readFileSync(join(root, "apps/cli/package.json"), "utf8");
    setManifestVersions(root, "0.1.0");
    expect(readFileSync(join(root, "apps/cli/package.json"), "utf8")).toBe(once);
  });
});

describe("statedVersion", () => {
  it("reads the root manifest's version, and refuses a root without one", () => {
    expect(statedVersion(fixture(uniform("0.3.7")))).toBe("0.3.7");
    const root = fixture({ ...uniform("0.1.0"), "package.json": undefined }, uniform("0.1.0"));
    expect(() => statedVersion(root)).toThrow("states no version");
  });
});
