import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkout } from "../shared/checkout.ts";
import { record } from "../shared/json.ts";

/*
 * Runs the shell that the job with `id-token` runs, as the workflow holds it, against a fake npm: the
 * job runs no file of the repository, so its rules live in the workflow.
 */

const step = (job: string, name: string): string => {
  const workflow = record(
    Bun.YAML.parse(readFileSync(join(checkout, ".github/workflows/publish.yml"), "utf8")),
  );
  const steps = record(record(workflow["jobs"])[job])["steps"];
  const found = (Array.isArray(steps) ? steps : [])
    .map((item) => record(item))
    .find((item) => item["name"] === name);
  const script = found?.["run"];
  if (typeof script !== "string") throw new Error(`publish.yml has no step "${name}" in ${job}.`);
  return script;
};

const roots: Array<string> = [];
afterEach(() => {
  roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true }));
});

const integrityOf = (text: string) =>
  `sha512-${createHash("sha512").update(text).digest("base64")}`;

/** The fake npm: `registry/<package>/<field>` files answer `view`, and every call is recorded. */
const npm = `#!/bin/bash
echo "$*" >> "$FAKE/calls"
case "$1" in
view)
  if [ -f "$FAKE/registry/$2/$3" ]; then cat "$FAKE/registry/$2/$3"; exit 0; fi
  if [ -n "\${NPM_DOWN:-}" ]; then echo "npm error code E503" >&2; exit 1; fi
  echo "npm error code E404" >&2
  exit 1
  ;;
publish)
  if [ -n "\${NPM_MOVES:-}" ]; then
    echo 9.9.9 > "$FAKE/registry/@tackup/docs/dist-tags.\${NPM_MOVES}"
  fi
  ;;
esac
`;

type Registry = Readonly<Record<string, string>>;

/** Runs a step; `registry` maps `package field` to what npm answers. */
const runStep = (
  script: string,
  registry: Registry,
  environment: Readonly<Record<string, string>> = {},
) => {
  const root = mkdtempSync(join(tmpdir(), "tack-publish-step-"));
  roots.push(root);
  const fake = join(root, "fake");
  mkdirSync(join(root, "bin"));
  mkdirSync(join(root, "tarballs"));
  mkdirSync(join(fake, "registry/@tackup/docs"), { recursive: true });
  writeFileSync(join(root, "bin/npm"), npm, { mode: 0o755 });
  for (const name of ["cli", "docs"]) writeFileSync(join(root, "tarballs", `${name}.tgz`), name);
  Object.entries(registry).forEach(([key, value]) => {
    const [name = "", field = ""] = key.split(" ");
    mkdirSync(join(fake, "registry", name), { recursive: true });
    writeFileSync(join(fake, "registry", name, field), value);
  });
  const result = spawnSync("bash", ["-e", "-c", script], {
    encoding: "utf8",
    env: {
      PATH: `${join(root, "bin")}:${process.env["PATH"]}`,
      FAKE: fake,
      RUNNER_TEMP: root,
      VERSION: "0.1.0",
      DIST_TAG: "next",
      ...environment,
    },
  });
  const calls = readFileSync(join(fake, "calls"), "utf8").trim().split("\n");
  return {
    status: result.status,
    output: result.stdout + result.stderr,
    writes: calls.filter((call) => call.startsWith("view") === false),
  };
};

describe("the publish step", () => {
  const publish = step("publish", "Publish docs, then cli");
  const published = {
    "@tackup/docs@0.1.0 dist.integrity": integrityOf("docs"),
    "@tackup/cli@0.1.0 dist.integrity": integrityOf("cli"),
  };

  it("publishes docs before cli under the given dist-tag, without lifecycle scripts", () => {
    const { status, writes, output } = runStep(publish, {});
    expect(status, output).toBe(0);
    expect(writes).toHaveLength(2);
    expect(writes[0]).toMatch(/docs\.tgz --tag next --access public --ignore-scripts$/);
    expect(writes[1]).toMatch(/cli\.tgz --tag next --access public --ignore-scripts$/);
  });

  it("skips a version npm has with the bytes built here", () => {
    const { status, writes, output } = runStep(publish, published);
    expect(status).toBe(0);
    expect(writes).toEqual([]);
    expect(output).toContain("already published with these bytes");
  });

  it("publishes only what is missing after a failed run", () => {
    const { writes } = runStep(publish, {
      "@tackup/docs@0.1.0 dist.integrity": integrityOf("docs"),
    });
    expect(writes).toHaveLength(1);
    expect(writes[0]).toContain("cli.tgz");
  });

  it("refuses a version npm has with other bytes, and publishes nothing", () => {
    const { status, writes, output } = runStep(publish, {
      ...published,
      "@tackup/docs@0.1.0 dist.integrity": integrityOf("other"),
    });
    expect(status).not.toBe(0);
    expect(writes).toEqual([]);
    expect(output).toContain("on npm with other bytes");
  });

  it("refuses to read a registry failure as an unpublished version", () => {
    const { status, writes } = runStep(publish, {}, { NPM_DOWN: "1" });
    expect(status).not.toBe(0);
    expect(writes).toEqual([]);
  });

  it.each([
    ["latest", "next"],
    ["latest", "exp"],
    ["next", "exp"],
  ])("fails when publishing moves %s of an %s publish", (moved, tag) => {
    const { status, output } = runStep(
      publish,
      { "@tackup/docs dist-tags.latest": "0.0.0", "@tackup/docs dist-tags.next": "0.0.0" },
      { DIST_TAG: tag, NPM_MOVES: moved },
    );
    expect(status).not.toBe(0);
    expect(output).toContain(`moved the dist-tag ${moved} of @tackup/docs`);
  });

  it("lets a release move next", () => {
    const { status, output } = runStep(
      publish,
      { "@tackup/docs dist-tags.next": "0.0.0" },
      { NPM_MOVES: "next" },
    );
    expect(status, output).toBe(0);
  });
});

describe("the promote step", () => {
  const promote = step("promote", "Move latest, docs before cli");

  it("moves latest of docs before cli", () => {
    const { status, writes } = runStep(promote, {
      "@tackup/docs dist-tags.latest": "0.0.0",
      "@tackup/cli dist-tags.latest": "0.0.0",
    });
    expect(status).toBe(0);
    expect(writes).toEqual([
      "dist-tag add @tackup/docs@0.1.0 latest",
      "dist-tag add @tackup/cli@0.1.0 latest",
    ]);
  });

  it("never moves latest back to an older version", () => {
    const { status, writes, output } = runStep(promote, {
      "@tackup/docs dist-tags.latest": "0.10.0",
      "@tackup/cli dist-tags.latest": "0.0.9",
    });
    expect(status).toBe(0);
    expect(output).toContain("@tackup/docs latest is 0.10.0");
    expect(writes).toEqual(["dist-tag add @tackup/cli@0.1.0 latest"]);
  });
});
