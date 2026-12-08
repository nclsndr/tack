/** The workspaces whose code ships. The package pins their npm dependencies in this order. */
export const shippedWorkspaces = [
  "apps/cli",
  "packages/docs",
  "packages/core",
  "packages/definitions",
  "packages/extension-docs",
  "packages/extension-scripts",
] as const;
