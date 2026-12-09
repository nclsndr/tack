import { describe, expect, it } from "@effect/vitest";
import { Schema } from "effect";
import { ProfileSchema } from "./profile-schema.ts";

const isProfile = Schema.is(ProfileSchema);
const withMember = (member: unknown) => ({ version: 1, name: "ci", members: [member] });

describe("profile file", () => {
  // Resolution reads each reference, and refuses one of a kind Tack does not deliver at its line.
  it("reads each member as one reference string, and refuses a mapping", () => {
    expect(isProfile(withMember("tools:agent:review"))).toBe(true);
    expect(isProfile(withMember({ kind: "agent", name: "review" }))).toBe(false);
  });
});
