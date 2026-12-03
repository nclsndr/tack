import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkout } from "../shared/checkout.ts";

const roots: Array<string> = [];
afterEach(() => {
  roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true }));
});
const build = (environment: Readonly<Record<string, string>>) => {
  const root = mkdtempSync(join(tmpdir(), "tack-build-package-"));
  roots.push(root);
  const output = join(root, "package");
  const built = spawnSync(
    process.execPath,
    [join(checkout, "scripts/package/build.command.ts"), output],
    { cwd: checkout, env: { ...process.env, ...environment }, encoding: "utf8" },
  );
  return { built, output };
};

describe("the package build", () => {
  it.each([
    ["an empty commit stamp", { TACK_BUILD_COMMIT: "" }, "Set TACK_BUILD_COMMIT"],
    ["an invalid commit stamp", { TACK_BUILD_COMMIT: "not-a-hash" }, "Set TACK_BUILD_COMMIT"],
    [
      "a plain version from the environment",
      { TACK_PACKAGE_VERSION: "0.9.9" },
      "TACK_PACKAGE_VERSION",
    ],
  ])("fails before writing anything for %s", (_, environment, refusal) => {
    const { built, output } = build({ TACK_BUILD_COMMIT: "abcdef0", ...environment });

    expect(built.status, built.stdout + built.stderr).not.toBe(0);
    expect(built.stderr).toContain(refusal);
    expect(existsSync(output)).toBe(false);
  });
});
