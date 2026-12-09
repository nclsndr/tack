import { BunServices } from "@effect/platform-bun";
import { Effect } from "effect";
import { expect, it } from "vitest";
import { withNestedSources } from "../../src/features/check/nested-sources.ts";
import { repositoryRoot } from "#test/support/paths.ts";

/**
 * Contributors check this repository's skills with `tack source check` from its root. Its only
 * nested sources are the built-in ones of the extensions, which a path check refuses, so that
 * check must stay clean of `nested-source-not-read`.
 */
it("names no nested source in a check of this repository's own source", async () => {
  const [checked] = await Effect.runPromise(
    withNestedSources([{ kind: "source", path: repositoryRoot, findings: [] }]).pipe(
      Effect.provide(BunServices.layer),
    ),
  );
  expect(checked?.findings).toEqual([]);
});
