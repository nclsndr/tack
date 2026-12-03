/** One check of a gate run, and what it found. */
export type CheckResult = {
  readonly check: string;
  readonly ok: boolean;
  readonly detail?: unknown;
};

/** Records checks as they run; a failed one does not stop the next. */
export type CheckRecorder = {
  readonly results: ReadonlyArray<CheckResult>;
  readonly check: (name: string, body: () => unknown) => Promise<void>;
};

/** Starts an empty record. */
export const makeRecorder = (): CheckRecorder => {
  const results: Array<CheckResult> = [];
  return {
    results,
    check: async (name, body) => {
      try {
        const detail = await body();
        results.push({ check: name, ok: true, ...(detail === undefined ? {} : { detail }) });
      } catch (error) {
        results.push({ check: name, ok: false, detail: String(error).slice(0, 4000) });
      }
    },
  };
};

/** The last line of a gate run: how many checks passed, and the names of those that did not. */
export const summaryOf = (label: string, results: ReadonlyArray<CheckResult>): string => {
  const failed = results.filter(({ ok }) => ok === false);
  return `SUMMARY ${label} passed=${results.length - failed.length}/${results.length}${failed.length === 0 ? "" : ` failed=${failed.map(({ check }) => check).join(",")}`}`;
};
