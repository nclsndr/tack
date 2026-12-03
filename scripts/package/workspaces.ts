/** The workspaces whose code ships. The package pins their npm dependencies in this order. */
export const shippedWorkspaces = [
  "apps/cli",
  "packages/reader",
  "packages/core",
  "packages/definitions",
  "packages/extension-docs",
  "packages/extension-scripts",
] as const;

/** Whether a copied file ships: tests, and the test helpers beside production source, stay behind. */
export const isShippedFile = (path: string): boolean =>
  /\.test\.[cm]?[jt]sx?$|\.test-support\.[cm]?[jt]sx?$/.test(path) === false;
