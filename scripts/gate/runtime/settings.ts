/** What one run of the runtime gate proves, and about which command. */
export type RuntimeGateSettings = {
  /** Names the run in its report. */
  readonly label: string;
  /** The Tack command: an executable and the arguments before Tack's own. */
  readonly command: readonly [string, ...ReadonlyArray<string>];
  /** The `PATH` of the command, so a Node lane can prove it needs no Bun. */
  readonly path: string | undefined;
  /** Where the scratch directory goes; the system temporary directory when unset. */
  readonly root: string | undefined;
  /** The runtime the script worker must run under. */
  readonly runtime: string | undefined;
  /** Whether the command is an installed package: its built-ins, state files and Effect are checked. */
  readonly packageRun: boolean;
  /** Whether the docs reader is missing on purpose. */
  readonly readerAbsent: boolean;
  /** The stamp that `tack --version` must report. */
  readonly stamp: string | undefined;
  /** A `tsc` that must accept a script `tack script types` typed. */
  readonly tsc: string | undefined;
};

/** Reads the gate's arguments and environment. */
export const readSettings = (
  args: ReadonlyArray<string>,
  environment: Readonly<Record<string, string | undefined>>,
): RuntimeGateSettings => {
  const [label, separator, executable, ...rest] = args;
  if (label === undefined || separator !== "--" || executable === undefined)
    throw new Error("Usage: bun scripts/gate/runtime.command.ts <label> -- <command...>");
  return {
    label,
    command: [executable, ...rest],
    path: environment["GATE_PATH"] ?? environment["PATH"],
    root: environment["GATE_ROOT"],
    runtime: environment["GATE_RUNTIME"],
    packageRun: environment["GATE_PACKAGE"] === "1",
    readerAbsent: environment["GATE_READER"] === "absent",
    stamp: environment["GATE_STAMP"],
    tsc: environment["GATE_TSC"],
  };
};
