import { it, expect } from "@effect/vitest";
import { Effect } from "effect";
import type { ExtensionSlots } from "../extensions/slot-contract.ts";
import { ExtensionContributions, filledSlots } from "./extension-slots.ts";

const statusOf: NonNullable<ExtensionSlots["statusProject"]> = () => ({ docsDestination: "x" });
const contributions: ReadonlyArray<ExtensionSlots> = [
  { id: "docs", statusProject: statusOf },
  { id: "scripts" },
];

it.effect.each([
  ["no extension is on", undefined, []],
  ["the one that fills it is on", ["docs"], ["docs"]],
  ["only one that leaves it empty is on", ["scripts"], []],
  ["both are on", ["docs", "scripts"], ["docs"]],
] as const)("lists a slot's fills when %s", ([, enabledExtensions, owners]) =>
  Effect.gen(function* () {
    const filled = yield* filledSlots(enabledExtensions, "statusProject");
    expect(filled.map(({ owner }) => owner)).toEqual(owners);
    expect(filled.every(({ fill }) => fill === statusOf)).toBe(true);
  }).pipe(Effect.provideService(ExtensionContributions, contributions)),
);

it.effect("fills no slot when the run loaded no extension", () =>
  Effect.gen(function* () {
    expect(yield* filledSlots(["docs", "scripts"], "statusProject")).toEqual([]);
  }),
);
