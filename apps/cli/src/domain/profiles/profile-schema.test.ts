import { describe, expect, it } from "@effect/vitest";
import { Schema } from "effect";
import { ProfileSchema } from "./profile-schema.ts";

const isProfile = Schema.is(ProfileSchema);
const withMember = (kind: string) => ({
  version: 1,
  name: "ci",
  members: [{ kind, name: "review" }],
});

describe("profile file", () => {
  it("refuses a member of kind command, a kind Tack no longer delivers", () => {
    expect(isProfile(withMember("agent"))).toBe(true);
    expect(isProfile(withMember("command"))).toBe(false);
  });
});
