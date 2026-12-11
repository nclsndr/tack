import { BunServices } from "@effect/platform-bun";
import { Effect } from "effect";
import { expect, it } from "vitest";
import { withNestedSources } from "../../src/features/check/nested-sources.ts";
import { repositoryRoot } from "#test/support/paths.ts";

/**
 * Contributors check this repository's skills with `tack source check` from its root. Its only
 * nested sources are the built-in ones of the extensions, which a path check refuses, and the
 * sources under `examples/`, each one standalone, so that check must stay clean of
 * `nested-source-not-read` everywhere else.
 */
it("names no nested source outside examples in a check of this repository's own source", async () => {
  const [checked] = await Effect.runPromise(
    withNestedSources([{ kind: "source", path: repositoryRoot, findings: [] }]).pipe(
      Effect.provide(BunServices.layer),
    ),
  );
  const examples = `${repositoryRoot}/examples/`;
  expect(checked?.findings.filter(({ file }) => file.startsWith(examples) === false)).toEqual([]);
});
