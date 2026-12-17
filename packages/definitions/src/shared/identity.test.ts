import { Schema } from "effect";
import { expect, it } from "vitest";
import { PortableNameSchema, portableNameMaxLength } from "./identity.ts";

const isPortableName = Schema.is(PortableNameSchema);

it("keeps a portable name to the 64 characters of an Agent Skills name", () => {
  expect(portableNameMaxLength).toBe(64);
  expect(isPortableName("a".repeat(portableNameMaxLength))).toBe(true);
  expect(isPortableName("a".repeat(portableNameMaxLength + 1))).toBe(false);
  expect(isPortableName("team-handbook")).toBe(true);
  for (const name of ["", "Team", "-team", "team-", "team--handbook", "team_handbook"])
    expect(isPortableName(name), name).toBe(false);
});
