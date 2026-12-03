import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { record } from "../../shared/json.ts";
import type { RuntimeGateSettings } from "./settings.ts";

/** The throwaway directories of one gate run, with the environment every command in it runs with. */
export type GateWorld = {
  readonly scratch: string;
  readonly home: string;
  /** Holds a `.env` and a `bunfig.toml` that must not configure Tack. */
  readonly hostile: string;
  /** A source with scripts and docs. */
  readonly source: string;
  /** A source that uses the script API and installs nothing. */
  readonly plain: string;
  readonly project: string;
  readonly environment: NodeJS.ProcessEnv;
};

/** Makes the scratch directory and names its parts. */
export const makeWorld = ({ label, path, root }: RuntimeGateSettings): GateWorld => {
  const scratch = realpathSync(mkdtempSync(join(root ?? tmpdir(), `tack-runtime-gate-${label}-`)));
  const home = join(scratch, "home");
  return {
    scratch,
    home,
    hostile: join(scratch, "hostile"),
    source: join(scratch, "fixture/source"),
    plain: join(scratch, "fixture/plain"),
    project: join(scratch, "fixture/project"),
    environment: {
      HOME: home,
      PATH: path,
      TMPDIR: join(scratch, "tmp"),
      XDG_CONFIG_HOME: join(home, ".config"),
      XDG_DATA_HOME: join(home, ".local/share"),
      XDG_CACHE_HOME: join(home, ".cache"),
      NO_PROXY: "127.0.0.1,localhost",
      TACK_API_TOKEN: "gate-s3cret",
    },
  };
};

type Envelope = Readonly<Record<string, unknown>>;

/** How one Tack run starts, beside the world's own directory and environment. */
type TackRun = { readonly cwd?: string; readonly env?: NodeJS.ProcessEnv };

/** Runs the command under test. */
export type Tack = {
  /** The envelope of a run, whatever its classification. */
  readonly run: (args: ReadonlyArray<string>, run?: TackRun) => Envelope;
  /** The envelope of a run that must succeed. */
  readonly succeed: (args: ReadonlyArray<string>, run?: TackRun) => Envelope;
};

/** Runs the command of the settings in a world, through `--json`. */
export const makeTack = (
  { command: [executable, ...prefix] }: RuntimeGateSettings,
  { hostile, environment }: GateWorld,
): Tack => {
  const run = (args: ReadonlyArray<string>, { cwd = hostile, env = {} }: TackRun = {}) => {
    const { stdout, stderr } = spawnSync(executable, [...prefix, "--json", ...args], {
      cwd,
      env: { ...environment, ...env },
      encoding: "utf8",
      timeout: 120_000,
    });
    try {
      return record(JSON.parse(stdout));
    } catch {
      throw new Error(`No JSON envelope from ${args.join(" ")}: ${stdout}${stderr}`);
    }
  };
  return {
    run,
    succeed: (args, options) => {
      const envelope = run(args, options);
      if (envelope["classification"] !== "success")
        throw new Error(
          `${args.join(" ")}: ${JSON.stringify(envelope["diagnostics"] ?? envelope)}`,
        );
      return envelope;
    },
  };
};
