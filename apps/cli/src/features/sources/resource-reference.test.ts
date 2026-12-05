import { Effect, Exit } from "effect";
import { expect, it } from "vitest";
import {
  pickReferenceFor,
  referenceFor,
  resolvePickReference,
  resolveResourceReference,
  sourceQualifier,
  type ReferenceIndex,
} from "./resource-reference.ts";
import { generatedSkillRegistrationId } from "../../domain/generated/sources-skill.ts";

const team = "11111111-1111-4111-8111-111111111111";
const me = "22222222-2222-4222-8222-222222222222";
const entry = (sourceRegistrationId: string, kind: string, name: string) => ({
  address: { kind, name, sourceRegistrationId },
  sourceRegistrationId,
});
const source = (id: string, label: string, labelOrigin = "declared") => ({
  registration: { id },
  label,
  labelOrigin,
});

const index: ReferenceIndex = {
  entries: [
    entry(team, "skill", "review"),
    entry(me, "skill", "review"),
    entry(team, "skill", "lint"),
    entry(me, "command", "review"),
  ],
  sources: [source(team, "team"), source(me, "me")],
};

it("names a resource by its bare name only when its kind and name are unique", () => {
  expect(referenceFor(index, { kind: "skill", name: "lint", sourceRegistrationId: team })).toBe(
    "lint",
  );
  expect(referenceFor(index, { kind: "skill", name: "review", sourceRegistrationId: me })).toBe(
    "me:review",
  );
  // The same name of another kind does not make a skill ambiguous.
  expect(referenceFor(index, { kind: "command", name: "review", sourceRegistrationId: me })).toBe(
    "review",
  );
});

it("keeps a qualifier for a resource the catalog no longer holds, and for an unlabelled source", () => {
  const gone = "33333333-3333-4333-8333-333333333333";
  expect(referenceFor(index, { kind: "skill", name: "lint", sourceRegistrationId: gone })).toBe(
    `${gone}:lint`,
  );
  // One resource of that name, but from another source: a bare name would point elsewhere.
  expect(referenceFor(index, { kind: "skill", name: "lint", sourceRegistrationId: me })).toBe(
    "me:lint",
  );
  const clashing = { ...index, sources: [source(team, "team", "clashing"), source(me, "me")] };
  expect(
    referenceFor(clashing, { kind: "skill", name: "review", sourceRegistrationId: team }),
  ).toBe(`${team}:review`);
  expect(sourceQualifier({}, team)).toBe(team);
});

it("names a skill Tack generates by its name, which no catalog holds", () => {
  const generated = {
    kind: "skill",
    name: "tack-sources",
    sourceRegistrationId: generatedSkillRegistrationId,
  };
  expect(referenceFor(index, generated)).toBe("tack-sources");
  expect(sourceQualifier(index, generatedSkillRegistrationId)).toBe("generated");
});

const catalog = {
  entries: [
    entry(team, "skill", "review"),
    entry(me, "skill", "review"),
    entry(team, "skill", "lint"),
  ].map((item) => ({ ...item, address: { ...item.address, kind: "skill" as const } })),
  sources: [source(team, "team"), source(me, "me")],
};

it("keeps the chosen target in every command a failed reference suggests", () => {
  const exit = Effect.runSyncExit(
    resolveResourceReference(catalog, "review", ["skill"], "tack script run", [
      "--project",
      "demo",
    ]),
  );
  expect(Exit.isFailure(exit)).toBe(true);
  expect(JSON.stringify(exit)).toContain(
    "tack script run team:review --project demo or tack script run me:review --project demo",
  );
});

it("names a selectable resource by its source, its kind and its name", () => {
  expect(pickReferenceFor(index, { kind: "skill", name: "lint", sourceRegistrationId: team })).toBe(
    "team:skill:lint",
  );
  expect(
    pickReferenceFor(index, { kind: "command", name: "review", sourceRegistrationId: me }),
  ).toBe("me:command:review");
  const clashing = { ...index, sources: [source(team, "team", "clashing"), source(me, "me")] };
  expect(
    pickReferenceFor(clashing, { kind: "skill", name: "review", sourceRegistrationId: team }),
  ).toBe(`${team}:skill:review`);
});

const selectable = {
  entries: [
    { address: { kind: "skill" as const, name: "review" }, sourceRegistrationId: me },
    { address: { kind: "command" as const, name: "review" }, sourceRegistrationId: me },
    { address: { kind: "command" as const, name: "deploy" }, sourceRegistrationId: team },
  ],
  sources: [source(team, "team"), source(me, "me")],
};
const pickKinds = ["skill", "command"] as const;

it("resolves the skill and the command that share a name, each by its kind", () => {
  expect(
    Effect.runSync(resolvePickReference(selectable, "me:skill:review", pickKinds)),
  ).toMatchObject({ address: { kind: "skill", name: "review" }, sourceRegistrationId: me });
  expect(
    Effect.runSync(resolvePickReference(selectable, `${me}:command:review`, pickKinds)),
  ).toMatchObject({ address: { kind: "command", name: "review" }, sourceRegistrationId: me });
  expect(
    Effect.runSync(resolvePickReference(selectable, "team:command:deploy", pickKinds)),
  ).toMatchObject({ address: { kind: "command", name: "deploy" }, sourceRegistrationId: team });
});

it.each([
  "review",
  "me:review",
  "skill:review",
  "me:skills:review",
  "me:script:review",
  "me:context:review",
  "me:skill:",
  ":skill:review",
])("refuses %s, which is not source:kind:name", (reference) => {
  const error = Effect.runSync(Effect.flip(resolvePickReference(selectable, reference, pickKinds)));
  expect(error).toMatchObject({
    code: "resource-reference-invalid",
    message: `${reference} is not a resource reference. Write source:kind:name, where kind is skill or command, such as tools:skill:review. Run tack catalog to list each resource's reference.`,
    candidates: [],
    next: [["tack", "catalog"]],
  });
});

it("reports a well-formed reference that names no healthy resource", () => {
  for (const reference of ["absent:skill:review", "me:skill:absent", "team:skill:review"]) {
    const error = Effect.runSync(
      Effect.flip(resolvePickReference(selectable, reference, pickKinds)),
    );
    expect(error).toMatchObject({
      code: "resource-not-found",
      message: `No healthy resource matches ${reference}. Run tack catalog to inspect available resources.`,
    });
  }
});

it("refuses a pick reference whose source label several registrations share", () => {
  const shared = { ...selectable, sources: [source(team, "me"), source(me, "me")] };
  const error = Effect.runSync(
    Effect.flip(resolvePickReference(shared, "me:skill:review", pickKinds)),
  );
  expect(error).toMatchObject({ code: "source-label-ambiguous", candidates: [team, me] });
});

it("suggests a bare command when no flags are given", () => {
  const exit = Effect.runSyncExit(
    resolveResourceReference(catalog, "review", ["skill"], "tack script run"),
  );
  expect(JSON.stringify(exit)).toContain(
    "Use tack script run team:review or tack script run me:review.",
  );
});

it("refuses a source label that several registrations share", () => {
  const shared = { ...catalog, sources: [source(team, "team"), source(me, "team")] };
  const error = Effect.runSync(
    Effect.flip(resolveResourceReference(shared, "team:review", ["skill"], "tack pick include")),
  );
  expect(error).toMatchObject({
    code: "source-label-ambiguous",
    message: "Source label team belongs to several registrations. Use one registration ID.",
    candidates: [team, me],
  });
});

it("resolves a reference qualified with a registration ID or a label to that source", () => {
  expect(
    Effect.runSync(
      resolveResourceReference(catalog, `${me}:review`, ["skill"], "tack pick include"),
    ),
  ).toMatchObject({ sourceRegistrationId: me });
  expect(
    Effect.runSync(
      resolveResourceReference(catalog, "team:review", ["skill"], "tack pick include"),
    ),
  ).toMatchObject({ sourceRegistrationId: team });
});

it("reports a reference that matches nothing", () => {
  const error = Effect.runSync(
    Effect.flip(resolveResourceReference(catalog, "absent", ["skill"], "tack pick include")),
  );
  expect(error).toMatchObject({
    code: "resource-not-found",
    message: "No healthy resource matches absent. Run tack catalog to inspect available resources.",
  });
});
