import { Effect } from "effect";
import { expect, it } from "vitest";
import {
  listedReference,
  parsePickReference,
  readPickReference,
  referenceFor,
  resolvePickReference,
  resolveResourceReference,
  sourceIdOf,
  withNamedSources,
  type ReferenceIndex,
} from "./resource-reference.ts";
import { pickReferenceFor, sourceQualifier } from "../../domain/references/resource-reference.ts";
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
    { address: { kind: "skill" as const, name: "review", sourceRegistrationId: me } },
    { address: { kind: "command" as const, name: "review", sourceRegistrationId: me } },
    { address: { kind: "command" as const, name: "deploy", sourceRegistrationId: team } },
    { address: { kind: "script" as const, name: "review", sourceRegistrationId: me } },
  ],
  sources: [source(team, "team"), source(me, "me")],
};

it("resolves the skill and the command that share a name, each by its kind", () => {
  expect(Effect.runSync(resolvePickReference(selectable, "me:skill:review"))).toEqual({
    kind: "skill",
    name: "review",
    sourceRegistrationId: me,
  });
  expect(Effect.runSync(resolvePickReference(selectable, `${me}:command:review`))).toEqual({
    kind: "command",
    name: "review",
    sourceRegistrationId: me,
  });
  expect(Effect.runSync(resolvePickReference(selectable, "team:command:deploy"))).toEqual({
    kind: "command",
    name: "deploy",
    sourceRegistrationId: team,
  });
});

it.each([
  "me:skills:review",
  "me:script:review",
  "me:context:review",
  "me:Skill:review",
  "me:skill:",
  ":skill:review",
  "Me:skill:review",
  "me:skill:review ",
  "me:skill:re:view",
  "me:skill:review:",
  "me::skill:review",
])("refuses %s, which is not source:kind:name, and teaches the form", (reference) => {
  const error = Effect.runSync(Effect.flip(parsePickReference(reference)));
  expect(error).toMatchObject({
    code: "resource-reference-invalid",
    message: `${reference} is not a resource reference. Write source:kind:name, where kind is skill, command, or agent, such as tools:skill:review. Run tack catalog to list each resource's reference.`,
    candidates: [],
    next: [["tack", "catalog"]],
  });
});

it.each([
  { reference: "review", meant: ["me:skill:review", "me:command:review"] },
  { reference: "me:review", meant: ["me:skill:review", "me:command:review"] },
  { reference: `${me}:review`, meant: ["me:skill:review", "me:command:review"] },
  { reference: "me:skills:review", meant: ["me:skill:review", "me:command:review"] },
  { reference: "deploy", meant: ["team:command:deploy"] },
  { reference: "skill:deploy", meant: [] },
  { reference: "team:review", meant: [] },
])("names the references an old form such as $reference meant", ({ reference, meant }) => {
  const error = Effect.runSync(
    Effect.flip(
      readPickReference(
        selectable,
        selectable.entries.map(({ address }) => address),
        reference,
      ),
    ),
  );
  expect(error).toMatchObject({
    code: "resource-reference-invalid",
    candidates: meant,
    next: [["tack", "catalog"]],
  });
  expect(error.message).toContain(
    meant.length === 0
      ? "such as tools:skill:review. Run tack catalog"
      : `such as tools:skill:review. Did you mean ${meant.join(" or ")}? Run tack catalog`,
  );
});

it("reports a well-formed reference that names no healthy resource", () => {
  for (const reference of ["me:skill:absent", "team:skill:review", "me:skill:deploy"]) {
    const error = Effect.runSync(Effect.flip(resolvePickReference(selectable, reference)));
    expect(error).toMatchObject({
      code: "resource-not-found",
      message: `No healthy resource matches ${reference}. Run tack catalog to inspect available resources.`,
      next: [["tack", "catalog"]],
    });
  }
});

it("reports a source part that names no registered source", () => {
  const gone = "33333333-3333-4333-8333-333333333333";
  const error = Effect.runSync(
    Effect.flip(resolvePickReference(selectable, "absent:skill:review")),
  );
  expect(error).toMatchObject({
    code: "source-not-found",
    message:
      "No registered source is named absent. Run tack source to list each source's label and registration ID.",
    candidates: [],
    next: [["tack", "source"]],
  });
  // A registration ID needs no label, so it reads without any source listed.
  expect(Effect.runSync(sourceIdOf({}, gone))).toBe(gone);
  expect(Effect.runSync(Effect.flip(sourceIdOf({}, "absent")))).toMatchObject({
    code: "source-not-found",
  });
});

it("refuses a pick reference whose source label several registrations share", () => {
  const shared = { ...selectable, sources: [source(team, "me"), source(me, "me")] };
  const error = Effect.runSync(Effect.flip(resolvePickReference(shared, "me:skill:review")));
  expect(error).toMatchObject({
    code: "source-label-ambiguous",
    message: "Source label me belongs to several registrations. Use one registration ID.",
    candidates: [team, me],
  });
});

const healthy = (id: string, label: string, labelOrigin = "declared") => ({
  ...source(id, label, labelOrigin),
  status: "healthy" as const,
  registration: { id, canonicalPath: `/Users/ada/sources/${label}` },
});
const unhealthy = (id: string, folder: string) => ({
  status: "unhealthy" as const,
  registration: { id, canonicalPath: `/Users/ada/sources/${folder}` },
});
const third = "44444444-4444-4444-8444-444444444444";

it.each([
  { case: "a label", sources: [healthy(team, "team"), healthy(me, "me")] },
  {
    case: "a label that is a kind word",
    sources: [healthy(team, "skill"), healthy(me, "command")],
  },
  {
    case: "a clashing label, printed as the registration ID",
    sources: [healthy(team, "team", "clashing"), healthy(me, "team", "clashing")],
  },
  {
    case: "no label",
    sources: [team, me].map((id) => ({
      status: "healthy" as const,
      registration: { id, canonicalPath: `/Users/ada/sources/${id}` },
    })),
  },
  {
    case: "an unhealthy source's folder name",
    sources: [unhealthy(team, "team-folder"), healthy(me, "me"), unhealthy(third, "me")],
  },
])("reads back every pick reference it prints, for a source named by $case", ({ sources }) => {
  const named = withNamedSources({ sources });
  for (const sourceRegistrationId of [team, me])
    for (const kind of ["skill", "command"] as const) {
      const address = { kind, name: "review", sourceRegistrationId };
      expect(
        Effect.runSync(readPickReference(named, [], pickReferenceFor(named, address))),
      ).toEqual(address);
      expect(Effect.runSync(parsePickReference(pickReferenceFor(named, address)))).toMatchObject({
        kind,
        name: "review",
      });
    }
});

it("reads back the pick reference of a skill Tack generates, unless a source takes the label", () => {
  const generated = {
    kind: "skill" as const,
    name: "tack-sources",
    sourceRegistrationId: generatedSkillRegistrationId,
  };
  const reference = pickReferenceFor(index, generated);
  expect(reference).toBe("generated:skill:tack-sources");
  expect(Effect.runSync(readPickReference(index, [], reference))).toEqual(generated);
  const labelled = { sources: [source(team, "generated")] };
  expect(Effect.runSync(sourceIdOf(labelled, "generated"))).toBe(team);
});

it("names an unhealthy source by its folder only when no other source takes that name", () => {
  const named = withNamedSources({
    sources: [unhealthy(team, "team-folder"), healthy(me, "me"), unhealthy(third, "me")],
  });
  expect(pickReferenceFor(named, { kind: "skill", name: "lint", sourceRegistrationId: team })).toBe(
    "team-folder:skill:lint",
  );
  expect(
    pickReferenceFor(named, { kind: "skill", name: "lint", sourceRegistrationId: third }),
  ).toBe(`${third}:skill:lint`);
  const unlisted = {};
  expect(withNamedSources(unlisted)).toBe(unlisted);
});

it("lists a selectable resource by its pick reference and any other by its shortest reference", () => {
  expect(listedReference(index, { kind: "skill", name: "lint", sourceRegistrationId: team })).toBe(
    "team:skill:lint",
  );
  const withScript = { ...index, entries: [...index.entries, entry(team, "script", "lint")] };
  expect(
    listedReference(withScript, { kind: "script", name: "lint", sourceRegistrationId: team }),
  ).toBe("lint");
});

const scripts = {
  entries: [
    entry(team, "script", "deploy"),
    entry(me, "script", "deploy"),
    entry(team, "script", "lint"),
  ].map((item) => ({ ...item, address: { ...item.address, kind: "script" as const } })),
  sources: [source(team, "team"), source(me, "me")],
};

it("keeps the chosen target in every command a failed script reference suggests", () => {
  const error = Effect.runSync(
    Effect.flip(
      resolveResourceReference(scripts, "deploy", ["script"], "tack script run", [
        "--project",
        "demo",
      ]),
    ),
  );
  expect(error).toMatchObject({
    code: "resource-ambiguous",
    candidates: [
      "tack script run team:deploy --project demo",
      "tack script run me:deploy --project demo",
    ],
  });
  expect(
    Effect.runSync(
      Effect.flip(resolveResourceReference(scripts, "deploy", ["script"], "tack script run")),
    ),
  ).toMatchObject({
    message:
      "deploy matches several resources. Use tack script run team:deploy or tack script run me:deploy.",
  });
});

it("refuses a script source label that several registrations share", () => {
  const shared = { ...scripts, sources: [source(team, "team"), source(me, "team")] };
  const error = Effect.runSync(
    Effect.flip(resolveResourceReference(shared, "team:deploy", ["script"], "tack script run")),
  );
  expect(error).toMatchObject({
    code: "source-label-ambiguous",
    message: "Source label team belongs to several registrations. Use one registration ID.",
    candidates: [team, me],
  });
});

it("resolves a script reference qualified with a registration ID or a label to that source", () => {
  expect(
    Effect.runSync(
      resolveResourceReference(scripts, `${me}:deploy`, ["script"], "tack script run"),
    ),
  ).toMatchObject({ sourceRegistrationId: me });
  expect(
    Effect.runSync(resolveResourceReference(scripts, "team:deploy", ["script"], "tack script run")),
  ).toMatchObject({ sourceRegistrationId: team });
  expect(
    Effect.runSync(resolveResourceReference(scripts, "lint", ["script"], "tack script run")),
  ).toMatchObject({ address: { name: "lint" }, sourceRegistrationId: team });
});

it("reports a script reference that matches nothing", () => {
  const error = Effect.runSync(
    Effect.flip(resolveResourceReference(scripts, "absent", ["script"], "tack script run")),
  );
  expect(error).toMatchObject({
    code: "resource-not-found",
    message: "No healthy resource matches absent. Run tack catalog to inspect available resources.",
  });
});
