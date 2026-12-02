import { it, expect } from "@effect/vitest";
import { extensionManifests } from "@tackup/definitions";
import { Effect } from "effect";
import { allExtensions } from "#test/support/views.ts";
import type { ExtensionSlots } from "../extensions/slot-contract.ts";
import { ExtensionContributions, filledSlots } from "./extension-slots.ts";

const statusOf: NonNullable<ExtensionSlots["statusProject"]> = () => ({ docsDestination: "x" });

/** Both extensions, `docs` with its status slot, and the IDs a run loaded. */
const contributing = (loaded: Array<string>, docs: ExtensionSlots) =>
  [docs, { id: "scripts" as const }].map((slots) => ({
    id: slots.id,
    load: Effect.sync(() => {
      loaded.push(slots.id);
      return slots;
    }),
  }));

it.effect.each([
  ["no extension is on", undefined, []],
  ["the one that fills it is on", ["docs"], ["docs"]],
  ["only one that leaves it empty is on", ["scripts"], []],
  ["both are on", ["docs", "scripts"], ["docs"]],
] as const)("lists a slot's fills, and loads only who fills it, when %s", ([, enabled, owners]) => {
  const loaded: Array<string> = [];
  return Effect.gen(function* () {
    const filled = yield* filledSlots(enabled, "statusProject");
    expect(filled.map(({ owner }) => owner)).toEqual(owners);
    expect(filled.every(({ fill }) => fill === statusOf)).toBe(true);
    expect(loaded).toEqual(owners);
  }).pipe(
    Effect.provideService(
      ExtensionContributions,
      contributing(loaded, { id: "docs", statusProject: statusOf }),
    ),
  );
});

it.effect("fills no slot when the run can load no extension", () =>
  Effect.gen(function* () {
    expect(yield* filledSlots(["docs", "scripts"], "statusProject")).toEqual([]);
  }),
);

it("names in each manifest exactly the slots the extension fills", () => {
  for (const { id, slots } of allExtensions)
    expect(
      Object.keys(slots)
        .filter((key) => key !== "id")
        .sort(),
    ).toEqual([...extensionManifests[id].fills].sort());
});
