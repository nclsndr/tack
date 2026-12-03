import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runtimeDependencies } from "./build-recipe.ts";
import { waitForVersion } from "./registry.ts";

/**
 * The package gate. It builds the npm packages, packs them, installs the tarballs into a throwaway
 * prefix with npm (Node) or `bun add -g` (Bun), and runs the runtime gate against the installed CLI
 * with only that runtime and git on `PATH`. It installs `@tackup/docs` beside `@tackup/cli`, or with
 * `core` the CLI alone, which must then refuse to turn docs on and name the install command. It
 * fails when the installed CLI has a runtime dependency, or the install brought one. Every install
 * and cache stays inside one new directory under `GATE_ROOT` (default: the system temporary
 * directory), which it leaves in place.
 *
 * With `GATE_REGISTRY=<version>` it builds nothing: it waits for that version on npm and installs it
 * from there, as a user does, and with Node it also verifies the registry signatures. `GATE_STAMP`
 * is then the stamp `tack --version` must report.
 *
 * Usage: bun scripts/gate-package.ts node <path to a node binary> [core]
 *        bun scripts/gate-package.ts bun <path to a bun binary> [core]
 */
const [runtime, binary, lane = "docs"] = process.argv.slice(2);
const registryVersion = process.env["GATE_REGISTRY"];
if (
  (runtime !== "node" && runtime !== "bun") ||
  binary === undefined ||
  (lane !== "docs" && lane !== "core")
)
  throw new Error("Usage: bun scripts/gate-package.ts <node|bun> <runtime binary> [core]");

const checkout = dirname(import.meta.dirname);
const root = realpathSync(
  mkdtempSync(join(process.env["GATE_ROOT"] ?? tmpdir(), `tack-package-gate-${runtime}-${lane}-`)),
);
const tools = join(root, "tools");
for (const directory of ["home", "tmp", "tarballs", "tools", "prefix"])
  mkdirSync(join(root, directory), { recursive: true });
symlinkSync(realpathSync(binary), join(tools, runtime));
const git = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
symlinkSync(git, join(tools, "git"));
writeFileSync(join(root, "npmrc"), "");
writeFileSync(join(root, "empty-bunfig.toml"), "");

/** Everything an install may write goes under the gate root. */
const isolated: NodeJS.ProcessEnv = {
  HOME: join(root, "home"),
  TMPDIR: join(root, "tmp"),
  XDG_CONFIG_HOME: join(root, "home/.config"),
  XDG_DATA_HOME: join(root, "home/.local/share"),
  XDG_CACHE_HOME: join(root, "home/.cache"),
  npm_config_cache: join(root, "npm-cache"),
  npm_config_prefix: join(root, "prefix"),
  npm_config_userconfig: join(root, "npmrc"),
  BUN_INSTALL: join(root, "bun"),
  BUN_INSTALL_CACHE_DIR: join(root, "bun-cache"),
  PATH: `${dirname(realpathSync(binary))}:${dirname(git)}:/usr/bin:/bin`,
};
const run = (command: string, args: ReadonlyArray<string>, cwd = root) => {
  const result = spawnSync(command, args, { cwd, env: isolated, encoding: "utf8" });
  if (result.status !== 0)
    throw new Error(`${command} ${args.join(" ")} failed:\n${result.stdout}${result.stderr}`);
  return result.stdout;
};

const packageIds = lane === "core" ? (["cli"] as const) : (["cli", "docs"] as const);

/** What the package manager installs: a tarball per package, or the published version. */
const specs = async (
  packOne: (directory: string, destination: string) => void,
): Promise<ReadonlyArray<string>> => {
  if (registryVersion !== undefined) {
    await waitForVersion(
      packageIds.map((id) => `@tackup/${id}`),
      registryVersion,
    );
    return packageIds.map((id) => `@tackup/${id}@${registryVersion}`);
  }
  const output = join(root, "packages");
  // The build reads the checkout with the caller's tools; only the install and the gate are isolated.
  const built = spawnSync(process.execPath, [join(checkout, "scripts/build-package.ts"), output], {
    cwd: checkout,
    encoding: "utf8",
  });
  if (built.status !== 0)
    throw new Error(`The package build failed:\n${built.stdout}${built.stderr}`);
  return packageIds.map((id) => {
    const destination = join(root, "tarballs", id);
    mkdirSync(destination, { recursive: true });
    packOne(join(output, id), destination);
    const [tarball] = readdirSync(destination);
    if (tarball === undefined) throw new Error(`Packing @tackup/${id} produced no tarball.`);
    return join(destination, tarball);
  });
};

let command: ReadonlyArray<string>;
let modules: string;
if (runtime === "node") {
  const npm = join(dirname(realpathSync(binary)), "npm");
  const installed = await specs((directory, destination) => {
    run(npm, ["pack", directory, "--pack-destination", destination]);
  });
  run(npm, ["install", "--global", "--no-audit", "--no-fund", ...installed]);
  if (registryVersion !== undefined) {
    const project = join(root, "signatures");
    mkdirSync(project);
    writeFileSync(join(project, "package.json"), "{}\n");
    run(npm, ["install", "--no-audit", "--no-fund", ...installed], project);
    run(npm, ["audit", "signatures"], project);
  }
  command = [join(root, "prefix/bin/tack")];
  modules = join(root, "prefix/lib/node_modules");
} else {
  const installed = await specs((directory, destination) => {
    run(binary, ["pm", "pack", "--destination", destination], directory);
  });
  run(binary, ["add", "--global", ...installed]);
  modules = join(root, "bun/install/global/node_modules");
  command = [
    join(tools, "bun"),
    "--bun",
    "--no-env-file",
    `--config=${join(root, "empty-bunfig.toml")}`,
    join(modules, "@tackup/cli/dist/main.js"),
  ];
}

const installedCli = join(modules, "@tackup/cli");
const manifest: Readonly<Record<string, unknown>> = JSON.parse(
  readFileSync(join(installedCli, "package.json"), "utf8"),
);
// Without docs, the CLI must be the only package installed, whatever its manifest lists.
const brought =
  lane === "core"
    ? readdirSync(modules).filter((name) => name.startsWith(".") === false && name !== "@tackup")
    : [];
const dependencies = [
  ...runtimeDependencies(manifest),
  ...brought,
  ...readdirSync(installedCli).filter((name) => name === "node_modules"),
];
if (dependencies.length > 0)
  throw new Error(`@tackup/cli installs runtime dependencies: ${dependencies.join(", ")}.`);

const gate = spawnSync(
  process.execPath,
  [join(checkout, "scripts/gate-runtime.ts"), `package-${runtime}-${lane}`, "--", ...command],
  {
    cwd: checkout,
    env: {
      ...process.env,
      GATE_ROOT: root,
      GATE_PATH: `${tools}:/usr/bin:/bin`,
      GATE_RUNTIME: runtime,
      GATE_PACKAGE: "1",
      GATE_READER: lane === "core" ? "absent" : "installed",
      GATE_TSC: join(checkout, "node_modules/.bin/tsc"),
    },
    stdio: "inherit",
  },
);
process.exit(gate.status ?? 1);
