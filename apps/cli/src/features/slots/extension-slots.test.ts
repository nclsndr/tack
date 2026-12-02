import { it, expect } from "@effect/vitest";
import { Effect } from "effect";
import { runtimeFixture } from "#test/support/state-fixture.ts";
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
    const base = runtimeFixture({ data: {} });
    const state = {
      ...base,
      data: {
        ...base.data,
        ...(enabledExtensions === undefined ? {} : { enabledExtensions }),
      },
    };
    const filled = yield* filledSlots(state, "statusProject");
    expect(filled.map(({ owner }) => owner)).toEqual(owners);
    expect(filled.every(({ fill }) => fill === statusOf)).toBe(true);
  }).pipe(Effect.provideService(ExtensionContributions, contributions)),
);
