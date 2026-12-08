import { expect, it } from "vitest";
import { profileDeliveryCollisions } from "./inventory-collisions.ts";

it("finds competing linked deliveries without treating exact duplicates or inspectable kinds as collisions", () => {
  const address = (
    kind: "skill" | "command" | "agent" | "docs" | "script",
    sourceRegistrationId: string,
  ) => ({ kind, name: "review", sourceRegistrationId });
  expect(
    profileDeliveryCollisions([
      address("skill", "one"),
      address("skill", "one"),
      address("command", "two"),
    ]),
  ).toEqual([]);
  expect(
    profileDeliveryCollisions([
      address("skill", "one"),
      address("skill", "two"),
      address("command", "one"),
      address("command", "two"),
      address("agent", "one"),
      address("agent", "two"),
    ]),
  ).toEqual(
    (["skill", "command", "agent"] as const).map((kind) => ({
      name: `${kind}:review`,
      addresses: [address(kind, "one"), address(kind, "two")],
    })),
  );
  expect(
    profileDeliveryCollisions([
      address("docs", "one"),
      address("docs", "two"),
      address("script", "one"),
      address("script", "two"),
    ]),
  ).toEqual([]);
});
