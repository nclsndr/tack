import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { decodeState, encodeState } from "./state-codec.ts";
import { readLegacyDocsSettings } from "./legacy-docs-settings.ts";

const fixture = (path: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${path}`, import.meta.url)), "utf8"));

it.effect("reads a project's older docs settings as its docs slice, and writes it there", () =>
  Effect.gen(function* () {
    const read = yield* decodeState(fixture("legacy/docs-settings.state"));
    expect(read).toEqual(yield* decodeState(fixture("format-1/docsSettings.state")));
    expect(yield* encodeState(read)).toEqual(fixture("format-1/docsSettings.state"));
  }),
);

it.effect("refuses a project that holds its docs settings under both keys", () =>
  Effect.gen(function* () {
    const settings = { attachments: [] };
    const document = {
      format: 1,
      data: {
        enabledAdapters: [],
        sources: [],
        projects: [
          {
            name: "app",
            gitCommonDirectory: "/app/.git",
            roots: ["/app"],
            docs: settings,
            extensions: { docs: settings },
          },
        ],
        userChoices: [],
        links: [],
        journal: [],
      },
    };
    expect(yield* decodeState(document).pipe(Effect.flip)).toMatchObject({ _tag: "SchemaError" });
  }),
);

it("leaves anything that is not a state document with projects as it is", () => {
  for (const value of [
    null,
    [],
    "state",
    { format: 1 },
    { format: 1, data: { projects: "x" } },
    { format: 1, data: { projects: [1, { name: "app" }] } },
  ])
    expect(readLegacyDocsSettings(value)).toEqual(value);
});
