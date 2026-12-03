/**
 * The package gate. It builds the npm packages, packs them, installs the tarballs into a throwaway
 * prefix with npm (Node) or `bun add -g` (Bun), and runs the runtime gate against the installed CLI
 * with only that runtime and git on `PATH`. It installs `@tackup/docs` beside `@tackup/cli`, or with
 * `core` the CLI alone, which must then refuse to turn docs on and name the install command. It
 * fails when the installed CLI has a runtime dependency, or the install brought one.
 *
 * With `GATE_REGISTRY=<version>` it builds nothing: it waits for that version on npm and installs it
 * from there, as a user does, and with Node it also verifies the registry signatures. `GATE_STAMP`
 * is then the stamp `tack --version` must report. `GATE_ROOT` is where its new directory goes.
 *
 * Usage: bun scripts/gate/package.command.ts <node|bun> <runtime binary> [core]
 */
import { mkdirSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { buildPackages } from "../package/packages.ts";
import { packInto, type PackOne } from "../package/pack.ts";
import { waitForVersion } from "../release/registry.ts";
import { checkout } from "../shared/checkout.ts";
import { readJson } from "../shared/json.ts";
import { run } from "../shared/process.ts";
import { makeGateRoot } from "./isolation.ts";
import {
  broughtDependencies,
  laneIds,
  readRequest,
  registrySpecs,
  runtimeGateEnvironment,
} from "./lanes.ts";

const request = readRequest(process.argv.slice(2), process.env);
const { runtime, binary, lane, registryVersion } = request;
const { root, tools, environment: env } = makeGateRoot(runtime, lane, binary);
const isolated = (command: string, args: ReadonlyArray<string>, cwd = root) =>
  run(command, args, { cwd, env });

/** What the package manager installs: a tarball per package, or the published version. */
const specs = async (packOne: PackOne): Promise<ReadonlyArray<string>> => {
  if (registryVersion !== undefined) {
    await waitForVersion(
      laneIds(lane).map((id) => `@tackup/${id}`),
      registryVersion,
    );
    return registrySpecs(lane, registryVersion);
  }
  const { folders } = await buildPackages(join(root, "packages"));
  return laneIds(lane).map((id) => packInto(folders[id], join(root, "tarballs", id), packOne));
};

/** Installs the packages with npm, and returns where the CLI and its neighbours are. */
const installWithNode = async () => {
  const npm = join(dirname(realpathSync(binary)), "npm");
  const installed = await specs((folder, destination) => {
    isolated(npm, ["pack", folder, "--pack-destination", destination]);
  });
  isolated(npm, ["install", "--global", "--no-audit", "--no-fund", ...installed]);
  if (registryVersion !== undefined) {
    const project = join(root, "signatures");
    mkdirSync(project);
    writeFileSync(join(project, "package.json"), "{}\n");
    isolated(npm, ["install", "--no-audit", "--no-fund", ...installed], project);
    isolated(npm, ["audit", "signatures"], project);
  }
  return {
    modules: join(root, "prefix/lib/node_modules"),
    command: [join(root, "prefix/bin/tack")],
  };
};

/** Installs the packages with Bun, and returns where the CLI and its neighbours are. */
const installWithBun = async () => {
  const installed = await specs((folder, destination) => {
    isolated(binary, ["pm", "pack", "--destination", destination], folder);
  });
  isolated(binary, ["add", "--global", ...installed]);
  const modules = join(root, "bun/install/global/node_modules");
  return {
    modules,
    command: [
      join(tools, "bun"),
      "--bun",
      "--no-env-file",
      `--config=${join(root, "empty-bunfig.toml")}`,
      join(modules, "@tackup/cli/dist/main.js"),
    ],
  };
};

const { modules, command } = await (runtime === "node" ? installWithNode() : installWithBun());
const installedCli = join(modules, "@tackup/cli");
const brought = broughtDependencies(lane, {
  manifest: readJson(join(installedCli, "package.json")),
  files: readdirSync(installedCli),
  siblings: readdirSync(modules),
});
if (brought.length > 0)
  throw new Error(`@tackup/cli installs runtime dependencies: ${brought.join(", ")}.`);

const gate = spawnSync(
  process.execPath,
  [
    join(checkout, "scripts/gate/runtime.command.ts"),
    `package-${runtime}-${lane}`,
    "--",
    ...command,
  ],
  {
    cwd: checkout,
    env: {
      ...process.env,
      ...runtimeGateEnvironment(request, root, tools, join(checkout, "node_modules/.bin/tsc")),
    },
    stdio: "inherit",
  },
);
process.exit(gate.status ?? 1);
