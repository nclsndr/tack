/** How a failed run is classified in the public envelope; success and partial are not failures. */
export const failureClassifications = [
  "domain",
  "invalid-invocation",
  "invalid-configuration",
  "persistence",
  "internal",
  "interruption",
] as const;
