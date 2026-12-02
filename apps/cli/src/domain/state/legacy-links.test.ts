import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { decodeState, encodeState } from "./state-codec.ts";
import { readLegacyLinks } from "./legacy-links.ts";

const fixture = (path: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${path}`, import.meta.url)), "utf8"));

/** A state written before mounts had an owner, and the same state as this release writes it. */
const pairs = [
  ["links", "legacy/docs-delivery-links.state", "format-1/docsLinks.state"],
  ["journal entries", "legacy/docs-delivery-journal.state", "format-1/recovery.state"],
] as const;

it.effect.each(pairs)(
  "reads the docs delivery of older %s as a mount owned by docs, and writes the new spelling",
  ([, legacy, current]) =>
    Effect.gen(function* () {
      const read = yield* decodeState(fixture(legacy));
      expect(read).toEqual(yield* decodeState(fixture(current)));
      expect(yield* encodeState(read)).toEqual(fixture(current));
    }),
);

it("leaves agent links, and anything that is not a state document, as they are", () => {
  const agent = { delivery: { _tag: "agent", adapter: "codex" } };
  const document = {
    format: 1,
    data: { links: [agent], journal: [{ _tag: "create", link: agent }] },
  };
  expect(readLegacyLinks(document)).toEqual(document);
  for (const value of [
    null,
    [],
    "state",
    { format: 1 },
    { format: 1, data: { links: "x" } },
    { format: 1, data: { links: [1, { delivery: "docs" }], journal: [1, { _tag: "create" }] } },
  ])
    expect(readLegacyLinks(value)).toEqual(value);
});
