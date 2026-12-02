import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import {
  cliEntryPoint,
  entryPointOf,
  installKind,
  installKindOf,
  payloadPackage,
  payloadPackageOf,
  releaseSidecar,
  resolveBuiltIns,
  resolveExtensionBuiltIns,
  resolveSidecar,
  unsupportedManager,
  unsupportedManagerOf,
} from "./release.ts";

it("resolves sidecars beside the real executable, including through a link", () => {
  expect(
    resolveSidecar("/$bunfs/root/main.js", "/tmp/share/tack/releases/one/bin/tack", "worker.js"),
  ).toBe("/tmp/share/tack/releases/one/worker.js");
});

it("uses a compiled release's own built-ins and a checkout's beside its modules", () => {
  expect(resolveBuiltIns("/$bunfs/root/main.js", "/tmp/release/bin/tack")).toBe(
    "/tmp/release/builtins",
  );
  expect(resolveBuiltIns("file:///checkout/apps/cli/src/release.ts", "/bun")).toBe(
    "/checkout/apps/cli/src/builtins",
  );
});

it("finds an extension's built-ins beside the core's, or in its own package of a checkout", () => {
  expect(resolveExtensionBuiltIns("/$bunfs/root/main.js", "/tmp/release/builtins", "docs")).toBe(
    "/tmp/release/builtins/extensions/docs",
  );
  expect(
    resolveExtensionBuiltIns(
      "file:///checkout/apps/cli/src/release.ts",
      "/checkout/apps/cli/src/builtins",
      "docs",
    ),
  ).toBe("/checkout/packages/extension-docs/builtin");
});

it("tells how a run was installed, from Bun's global folder for a package", () => {
  const run = (packageRun: boolean, entryPoint = "/x/main.js") =>
    installKindOf({ packageRun, entryPoint });
  expect(run(true, "/usr/local/lib/node_modules/@tackup/cli/dist/main.js")).toBe("npm");
  expect(run(true, "/home/ada/.bun/install/global/node_modules/@tackup/cli/dist/main.js")).toBe(
    "bun",
  );
  expect(run(false)).toBe("source");
  expect(installKind()).toBe("source");
});

it("tells a pnpm or Volta global install, where Tack cannot add a package beside it", () => {
  const run = (packageRun: boolean, entryPoint: string) =>
    unsupportedManagerOf({ packageRun, entryPoint });
  expect(
    run(true, "/home/ada/.local/share/pnpm/global/5/node_modules/@tackup/cli/dist/main.js"),
  ).toBe("pnpm");
  expect(run(true, "/home/ada/Library/pnpm-global/node_modules/@tackup/cli/dist/main.js")).toBe(
    "pnpm",
  );
  expect(
    run(
      true,
      "/home/ada/.local/share/pnpm/store/v11/links/@tackup/cli/0.1.0/a/node_modules/main.js",
    ),
  ).toBe("pnpm");
  expect(run(true, "C:\\Users\\ada\\AppData\\Local\\pnpm\\global\\5\\.pnpm\\tack\\main.js")).toBe(
    "pnpm",
  );
  expect(run(true, "/home/ada/.volta/tools/image/packages/@tackup/cli/lib/main.js")).toBe("volta");
  expect(
    run(
      true,
      "C:\\Users\\ada\\AppData\\Local\\Volta\\tools\\image\\packages\\@tackup\\cli\\main.js",
    ),
  ).toBe("volta");
  expect(run(true, "/Users/ada/code/pnpm/node_modules/@tackup/cli/dist/main.js")).toBeUndefined();
  expect(run(true, "/usr/local/lib/node_modules/@tackup/cli/dist/main.js")).toBeUndefined();
  expect(run(false, "/home/ada/.volta/code/tack/apps/cli/src/main.ts")).toBeUndefined();
  expect(unsupportedManager()).toBeUndefined();
});

it("finds a payload package beside a package run, and in every checkout or release", () => {
  const versions: Record<string, string> = { "@tackup/docs": "0.4.0" };
  const installed = (name: string) => versions[name];
  expect(payloadPackageOf(true, "@tackup/docs", installed)).toEqual({
    _tag: "installed",
    version: "0.4.0",
  });
  expect(payloadPackageOf(true, "@tackup/other", installed)).toEqual({ _tag: "missing" });
  expect(payloadPackageOf(false, "@tackup/other", installed)).toEqual({ _tag: "included" });
  expect(payloadPackage("@tackup/docs")).toEqual({ _tag: "included" });
});

it("a source run finds sidecars beside its modules", () => {
  expect(releaseSidecar("worker.js")).toBe(fileURLToPath(new URL("worker.js", import.meta.url)));
});

it("a worker re-runs main.ts beside this module in a source run, and the bundle's entry otherwise", () => {
  expect(cliEntryPoint).toBe(fileURLToPath(new URL("main.ts", import.meta.url)));
  expect(entryPointOf("file:///package/dist/main.js", undefined)).toBe("/package/dist/main.js");
  // A split bundle may place this module in a chunk; the build names the entry beside it.
  expect(entryPointOf("file:///package/dist/chunk-A1B2.js", "./main.js")).toBe(
    "/package/dist/main.js",
  );
});
