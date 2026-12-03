import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { run } from "../shared/process.ts";

/** The throwaway directory a package gate installs into, and the environment that keeps it there. */
export type GateRoot = {
  readonly root: string;
  /** Holds only the runtime under test and Git, for the gate's `PATH`. */
  readonly tools: string;
  readonly environment: NodeJS.ProcessEnv;
};

/**
 * Makes a new directory for one gate: every install, cache and home the gate runs writes go under it,
 * and `tools` holds only the runtime and Git. It is left in place.
 *
 * @param binary - The runtime's binary; its package manager sits beside it.
 */
export const makeGateRoot = (runtime: string, label: string, binary: string): GateRoot => {
  const root = realpathSync(
    mkdtempSync(
      join(process.env["GATE_ROOT"] ?? tmpdir(), `tack-package-gate-${runtime}-${label}-`),
    ),
  );
  const tools = join(root, "tools");
  ["home", "tmp", "tarballs", "tools", "prefix"].forEach((folder) =>
    mkdirSync(join(root, folder), { recursive: true }),
  );
  symlinkSync(realpathSync(binary), join(tools, runtime));
  const git = run("sh", ["-c", "command -v git"]);
  symlinkSync(git, join(tools, "git"));
  writeFileSync(join(root, "npmrc"), "");
  writeFileSync(join(root, "empty-bunfig.toml"), "");
  return {
    root,
    tools,
    environment: {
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
    },
  };
};
