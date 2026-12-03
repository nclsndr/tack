/** What the running Tack tells the scripts extension about itself, so it can start a worker. */
export type RunHost = {
  /** The module that starts this Tack. */
  readonly entryPoint: string;
  /** The hidden first argument that turns the entry point into the worker. */
  readonly workerArgument: string;
  /** The signals that interrupt a run. */
  readonly interruptSignals: ReadonlyArray<NodeJS.Signals>;
};
