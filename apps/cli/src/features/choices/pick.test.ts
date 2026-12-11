import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import type { Choice } from "../../domain/choices/choice-schema.ts";
import { pickableCatalog, resolvePick, storedPickFor } from "./pick.ts";
import { generatedSkillRegistrationId } from "../../domain/generated/generated-skill.ts";

const tools = "11111111-1111-4111-8111-111111111111";
const broken = "22222222-2222-4222-8222-222222222222";
const gone = "33333333-3333-4333-8333-333333333333";
const builtin = "44444444-4444-4444-8444-444444444444";

const address = (sourceRegistrationId: string, kind: "skill" | "agent", name: string) => ({
  kind,
  name,
  sourceRegistrationId,
});

/**
 * `tools` holds a skill and an agent named review, the release a built-in skill, and `broken` is a
 * registered source Tack cannot read, so it has no label and no resource.
 */
const catalog = {
  entries: [
    { address: address(tools, "skill", "review") },
    { address: address(tools, "agent", "review") },
    { address: address(builtin, "skill", "use-tack"), origin: "builtin" },
  ],
  sources: [
    {
      status: "healthy" as const,
      label: "tools",
      registration: { id: tools, canonicalPath: "/Users/ada/sources/tools" },
    },
    {
      status: "healthy" as const,
      label: "tack",
      guidance: [{ when: "Before you edit any built-in skill.", body: "Do not." }],
      registration: { id: builtin, canonicalPath: "/Users/ada/release/tack" },
    },
    {
      status: "unhealthy" as const,
      registration: { id: broken, canonicalPath: "/Users/ada/sources/kit" },
    },
  ],
};

const pick = (sourceRegistrationId: string, kind: "skill" | "agent", name: string): Choice => ({
  address: address(sourceRegistrationId, kind, name),
  decision: "include",
  namespace: { _tag: "user" },
});

/** The user's picks: both review resources of `tools`, a skill of `broken`, one of a gone source. */
const choices = [
  pick(tools, "skill", "review"),
  pick(tools, "agent", "review"),
  pick(broken, "skill", "lint"),
  pick(gone, "skill", "format"),
];

const listPicks = ["tack", "pick"];
const stored = (reference: string) =>
  Effect.runSync(storedPickFor(catalog, choices, reference, listPicks));
const refused = (reference: string, picks: ReadonlyArray<Choice> = choices) =>
  Effect.runSync(Effect.flip(storedPickFor(catalog, picks, reference, listPicks)));

describe("the stored pick a reference names", () => {
  it.each([
    { reference: "tools:skill:review", expected: address(tools, "skill", "review") },
    { reference: "tools:agent:review", expected: address(tools, "agent", "review") },
    { reference: `${tools}:skill:review`, expected: address(tools, "skill", "review") },
    // An unhealthy source goes by the folder name `tack pick` prints for it, or by its ID.
    { reference: "kit:skill:lint", expected: address(broken, "skill", "lint") },
    { reference: `${broken}:skill:lint`, expected: address(broken, "skill", "lint") },
    // A source no longer registered keeps its picks reachable by registration ID.
    { reference: `${gone}:skill:format`, expected: address(gone, "skill", "format") },
  ])("finds $reference", ({ reference, expected }) => {
    expect(stored(reference)).toEqual(expected);
  });

  it("refuses a built-in skill, stored or not", () => {
    const lock = { code: "builtin-skill-locked", candidates: [] };
    expect(refused("tack:skill:use-tack")).toMatchObject(lock);
    expect(refused("tack:skill:use-tack", [pick(builtin, "skill", "use-tack")])).toMatchObject(
      lock,
    );
  });

  it("refuses a reference that names no stored pick, with the pick list as its fix", () => {
    expect(refused("tools:skill:review", [])).toEqual(
      expect.objectContaining({
        code: "resource-not-found",
        message: "No stored pick matches tools:skill:review. Run tack pick to list picks.",
        candidates: [],
        next: [listPicks],
      }),
    );
  });

  it("names the stored picks an old reference meant", () => {
    expect(refused("tools:review")).toMatchObject({
      code: "resource-reference-invalid",
      candidates: ["tools:skill:review", "tools:agent:review"],
    });
    expect(refused("lint")).toMatchObject({ candidates: ["kit:skill:lint"] });
  });

  it("refuses a source part that names no registered source", () => {
    expect(refused("nope:skill:review")).toMatchObject({ code: "source-not-found" });
  });
});

describe("the resource a reference names for a new pick", () => {
  const user = { _tag: "user" } as const;
  const project = { _tag: "project", projectName: "app" } as const;
  const excludable = (namespace: typeof user | typeof project, name: string) =>
    Effect.runSyncExit(
      resolvePick(pickableCatalog(catalog, "exclude", namespace), `generated:skill:${name}`),
    )._tag === "Success";

  it("lets an exclude, and only an exclude, name the guidance skill of a source with guidance", () => {
    const reference = "generated:skill:tack-guidance-tk";
    expect(
      Effect.runSync(resolvePick(pickableCatalog(catalog, "exclude", project), reference)),
    ).toEqual({
      kind: "skill",
      name: "tack-guidance-tk",
      sourceRegistrationId: generatedSkillRegistrationId,
    });
    expect(
      Effect.runSync(
        Effect.flip(resolvePick(pickableCatalog(catalog, "include", project), reference)),
      ),
    ).toMatchObject({ code: "resource-not-found" });
    // A source without guidance has no skill to exclude, and the retired sources skills are gone.
    for (const name of ["tools-guidance-tk", "tack-sources", "tack-user-sources"])
      expect(excludable(project, name), name).toBe(false);
  });

  it("lets an exclude for the user, and only for the user, name the user's resources skill", () => {
    expect(excludable(user, "tack-user-resources")).toBe(true);
    expect(excludable(project, "tack-user-resources")).toBe(false);
    expect(excludable(user, "tack-guidance-tk")).toBe(true);
  });

  it("resolves a catalog resource, and refuses one only a stored pick names", () => {
    expect(Effect.runSync(resolvePick(catalog, "tools:agent:review"))).toEqual(
      address(tools, "agent", "review"),
    );
    expect(Effect.runSync(Effect.flip(resolvePick(catalog, "kit:skill:lint")))).toMatchObject({
      code: "resource-not-found",
    });
  });
});
