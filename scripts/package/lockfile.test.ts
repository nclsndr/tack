import { describe, expect, it } from "vitest";
import { type Lockfile, lockedResolutions, lockedVersion } from "./lockfile.ts";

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

describe("lockedResolutions", () => {
  it("lists what the lockfile resolves, as a build compares an inlined package with it", () => {
    const resolutions = lockedResolutions({
      packages: {
        yaml: ["yaml@2.8.3", "", {}, "sha512-a"],
        "a/yaml": ["yaml@2.9.1", "", {}, "sha512-b"],
      },
    });
    expect([...resolutions]).toEqual(["yaml@2.8.3", "yaml@2.9.1"]);
  });
});
