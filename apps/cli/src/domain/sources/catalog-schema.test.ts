import { expect, it } from "vitest";
import { Schema } from "effect";
import { ResourceDependencySchema } from "./catalog-schema.ts";

const isDependency = Schema.is(ResourceDependencySchema);

it("names a dependency's source by its label, never by registration ID", () => {
  expect(isDependency({ kind: "skill", name: "git", source: "team" })).toBe(true);
  expect(
    isDependency({ kind: "skill", name: "git", source: "00000000-0000-4000-8000-000000000001" }),
  ).toBe(false);
});
