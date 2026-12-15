import { readdirSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import { expect, it } from "vitest";
import { testFolder } from "@tackup/test-kit/folders";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { runTackInProcess } from "#test/support/host-runner.ts";
import { repositoryRoot } from "#test/support/paths.ts";

const examples = readdirSync(join(repositoryRoot, "examples"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map(({ name }) => join(repositoryRoot, "examples", name));

/**
 * Contributors check this repository's skills with the `tack source check` of `AGENTS.md`, which
 * names the root and each example. An invalid example, or a nested source that is neither an
 * example nor a built-in one, is a finding.
 */
it("finds nothing in a check of this repository's own source and its examples", async () => {
  const run = await Effect.runPromise(
    runTackInProcess(["--json", "source", "check", repositoryRoot, ...examples], {
      cwd: repositoryRoot,
      home: await testFolder({}),
    }),
  );
  expect(decodeEnvelope(run.stdout).result).toMatchObject({
    checks: expect.arrayContaining(
      [repositoryRoot, ...examples].map((path) =>
        expect.objectContaining({ kind: "source", path }),
      ),
    ),
    findings: [],
  });
});
