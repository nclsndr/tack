/** What the running Tack tells the scripts extension about itself, so it can start a worker. */
export type RunHost = {
  /** Whether this is a compiled release, which ships its worker as a sidecar file. */
  readonly compiled: boolean;
  /** The worker sidecar of a compiled release. */
  readonly sidecar: string;
  /** The module that starts this Tack. */
  readonly entryPoint: string;
  /** The hidden first argument that turns the entry point into the worker. */
  readonly workerArgument: string;
  /** The signals that interrupt a run. */
  readonly interruptSignals: ReadonlyArray<NodeJS.Signals>;
};
