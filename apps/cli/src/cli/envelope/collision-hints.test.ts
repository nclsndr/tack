import { expect, it } from "vitest";
import { collisionCommands } from "./collision-hints.ts";
import { styleOf } from "../human/human.test-support.ts";
import { partialCauseDiagnostic } from "./partial-causes.ts";

const team = "11111111-1111-4111-8111-111111111111";
const me = "22222222-2222-4222-8222-222222222222";
const addresses = [
  { kind: "skill", name: "review", sourceRegistrationId: me },
  { kind: "skill", name: "review", sourceRegistrationId: team },
] as const;
const project = { _tag: "project-root", canonicalPath: "/work/demo", projectName: "demo" } as const;
const user = { _tag: "user", canonicalPath: "/home/me" } as const;

const labelled = styleOf({
  references: {
    entries: addresses.map((address) => ({
      address,
      sourceRegistrationId: address.sourceRegistrationId,
    })),
    sources: [
      { registration: { id: me }, label: "me", labelOrigin: "declared" },
      { registration: { id: team }, label: "team", labelOrigin: "declared" },
    ],
  },
});

it("names one exclude command per collision candidate, in the colliding namespace", () => {
  expect(collisionCommands({ target: project, addresses }, labelled.source)).toEqual([
    "tack pick exclude me:skill:review --project demo",
    "tack pick exclude team:skill:review --project demo",
  ]);
  expect(collisionCommands({ target: user, addresses }, labelled.source)).toEqual([
    "tack pick exclude me:skill:review --user",
    "tack pick exclude team:skill:review --user",
  ]);
  expect(
    collisionCommands(
      { target: { ...project, projectName: "my project" }, addresses },
      labelled.source,
    )[0],
  ).toBe("tack pick exclude me:skill:review --project 'my project'");
});

it("names an include, never an exclude, for a candidate that a selected resource requires", () => {
  const required = [addresses[1]];
  expect(collisionCommands({ target: project, addresses, required }, labelled.source)).toEqual([
    "tack pick exclude me:skill:review --project demo",
    "tack pick include team:skill:review --project demo",
  ]);
  expect(
    partialCauseDiagnostic({
      code: "selection-collision",
      subject: { adapter: "claude", target: project, addresses, required, name: "review" },
    }).message,
  ).toBe(
    `Two or more selected resources need the same destination name. Exclude all but one, or include the one a selected resource requires: tack pick exclude ${me}:skill:review --project demo or tack pick include ${team}:skill:review --project demo.`,
  );
});

it("puts the same commands in the cause message, by registration ID so the diagnostic stays stable", () => {
  const { message } = partialCauseDiagnostic({
    code: "selection-collision",
    subject: { adapter: "claude", target: project, addresses, name: "review" },
  });
  expect(message).toBe(
    `Two or more selected resources need the same destination name. Exclude all but one: tack pick exclude ${me}:skill:review --project demo or tack pick exclude ${team}:skill:review --project demo.`,
  );
  // Every other cause keeps its registry message.
  expect(
    partialCauseDiagnostic({ code: "project-removing", subject: { projectName: "demo" } }).message,
  ).toBe("A project is being removed; its selections are suspended until cleanup ends.");
});
