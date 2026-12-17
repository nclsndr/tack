import { defineConfig } from "vitest/config";

// Each CI shard sees only part of the suite, so only full runs and the shard merge check thresholds.
const sharded = process.argv.some((argument) => argument.startsWith("--shard"));

// The most uncovered items production source may have: CI's merged counts plus a small allowance
// for run-to-run noise. Lower these when coverage improves; raising one needs a stated reason in the PR.
const maxUncovered = { statements: 103, branches: 219, functions: 36, lines: 58 };

export default defineConfig({
  test: {
    include: [
      "apps/**/*.test.ts",
      "packages/**/*.test.ts",
      "evals/src/**/*.test.ts",
      "evals/tasks/**/*.test.ts",
      "scripts/**/*.test.ts",
      "test/**/*.test.ts",
    ],
    // Builds the CLI, then fails the run if its tests leave a new path in this repository.
    globalSetup: ["./test/setup/build-cli.ts", "./test/setup/repository-writes.ts"],
    // Drops inherited GIT_* variables in every worker and starts it outside the repository, so no
    // test runs Git or Tack against this clone.
    setupFiles: ["./test/setup/git-isolation.ts", "./test/setup/outside-repository.ts"],
    // No test reads or fills the built-ins folder the caller's shell configures.
    env: { TACK_BUILTINS_DIR: "" },
    testTimeout: 20_000,
    coverage: {
      // Production source, counted even when no test imports it.
      include: [
        "apps/*/src/**/*.{ts,tsx}",
        "apps/website/demo/**/*.ts",
        "packages/*/src/**/*.{ts,tsx}",
        "evals/src/**/*.ts",
      ],
      // Tests, the test helpers that live beside production source, and the shared test kit.
      exclude: [
        "**/*.test.{ts,tsx}",
        "**/*.test-support.ts",
        "packages/test-kit/**",
        "packages/docs/src/figures/*-fixtures.ts",
      ],
      reporter: ["text-summary"],
      thresholds: sharded
        ? undefined
        : {
            statements: -maxUncovered.statements,
            branches: -maxUncovered.branches,
            functions: -maxUncovered.functions,
            lines: -maxUncovered.lines,
          },
    },
  },
});
