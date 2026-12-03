import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { lockstepProblems, manifestPaths } from "../../../scripts/version/lockstep.ts";
import { stateFormatVersionProblems } from "../../../scripts/version/state-format.ts";
import { publishedPackageName } from "@tackup/definitions";
import { stateFormat } from "../src/domain/state/state-format.ts";

const repositoryRoot = resolve(import.meta.dirname, "../../..");
const decodeManifest = Schema.decodeUnknownSync(
  Schema.Struct({ version: Schema.String, private: Schema.Boolean }),
);

describe("repository versions", () => {
  it("keeps the four manifests and bun.lock on one plain 0.y.z version", () => {
    expect(lockstepProblems(repositoryRoot)).toEqual([]);
  });

  it("requires a new minor release when the state format changes", () => {
    const version = decodeManifest(
      JSON.parse(readFileSync(join(repositoryRoot, "package.json"), "utf8")),
    ).version;
    expect(stateFormatVersionProblems(stateFormat, version)).toEqual([]);
  });

  it("names the CLI workspace after the package Tack is published as", () => {
    const manifest: unknown = JSON.parse(
      readFileSync(join(repositoryRoot, "apps/cli/package.json"), "utf8"),
    );
    expect(Schema.decodeUnknownSync(Schema.Struct({ name: Schema.String }))(manifest).name).toBe(
      publishedPackageName,
    );
  });

  it("gives every package a plain 0.y.z version and keeps it private", () => {
    for (const path of manifestPaths) {
      const manifest = decodeManifest(JSON.parse(readFileSync(join(repositoryRoot, path), "utf8")));
      expect(manifest.version, path).toMatch(/^0\.\d+\.\d+$/);
      expect(manifest.private, path).toBe(true);
    }
  });
});

describe("parser version", () => {
  const sourceFiles = (directory: string): ReadonlyArray<string> =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? sourceFiles(path) : path.endsWith(".ts") ? [path] : [];
    });

  it("no longer hard codes 0.0.0 anywhere in the CLI sources", () => {
    const offenders = sourceFiles(join(repositoryRoot, "apps/cli/src")).filter((path) =>
      /version:\s*"0\.0\.0"/.test(readFileSync(path, "utf8")),
    );
    expect(offenders).toEqual([]);
  });
});
