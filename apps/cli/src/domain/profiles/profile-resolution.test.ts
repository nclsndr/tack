import { describe, expect, it } from "vitest";
import { resolveProfile } from "./profile-resolution.ts";
import type { Profile } from "./profile-schema.ts";
import type { Catalog, SkillCatalogEntry } from "../sources/catalog-schema.ts";

const team = "00000000-0000-4000-8000-000000000001";
const personal = "00000000-0000-4000-8000-000000000002";
const release = "00000000-0000-4000-8000-000000000003";
const labels = { [team]: "team", [personal]: "personal", [release]: "tack" } as const;
type SourceId = keyof typeof labels;

const skill = (
  sourceRegistrationId: SourceId,
  name: string,
  options: {
    readonly activation?: SkillCatalogEntry["activation"];
    readonly userActivation?: SkillCatalogEntry["activation"];
    readonly dependencies?: SkillCatalogEntry["dependencies"];
    readonly origin?: "builtin";
  } = {},
) =>
  ({
    activation: options.activation ?? "opt-in",
    ...(options.userActivation === undefined ? {} : { userActivation: options.userActivation }),
    ...(options.origin === undefined ? {} : { origin: options.origin }),
    address: { kind: "skill", name, sourceRegistrationId },
    dependencies: options.dependencies ?? [],
    description: `${name} description`,
    directoryPath: `/sources/${labels[sourceRegistrationId]}/skills/${name}`,
    frontmatter: { description: `${name} description`, name },
    projects: [],
    skillFilePath: `/sources/${labels[sourceRegistrationId]}/skills/${name}/SKILL.md`,
    sourcePath: `/sources/${labels[sourceRegistrationId]}`,
    sourceRegistrationId,
  }) satisfies SkillCatalogEntry;

const catalogOf = (entries: ReadonlyArray<SkillCatalogEntry>): Catalog => ({
  entries,
  quarantined: [],
  unhealthySources: [],
  sources: ([team, personal, release] as const).map((id) => ({
    registration: { id, canonicalPath: `/sources/${labels[id]}` },
    status: "healthy",
    label: labels[id],
    labelOrigin: "declared",
    dependsOn: id === team ? ["personal"] : [],
    ...(id === release ? { origin: "builtin" as const } : {}),
  })),
});

const profileOf = (members: Profile["members"]): Profile => ({ version: 1, name: "core", members });

const needsGit = [{ kind: "skill", name: "git", source: "team" }] as const;
const file = "/sources/team/profiles/core.yaml";

describe("profile members", () => {
  const entries = [skill(team, "review"), skill(personal, "git")];
  const reviewAddress = { kind: "skill", name: "review", sourceRegistrationId: team } as const;

  it("resolves each source:kind:name by its label, the profile's own label naming its source", () => {
    // Another registration that shares the owner's label never takes the owner's members.
    const catalog = catalogOf(entries);
    const clashing = {
      ...catalog,
      sources: [
        ...(catalog.sources ?? []),
        { ...catalog.sources![0]!, registration: { id: release, canonicalPath: "/elsewhere" } },
      ],
    };
    const report = resolveProfile(
      profileOf(["team:skill:review", "personal:skill:git"]),
      team,
      clashing,
      file,
    );
    expect(report.findings).toEqual([]);
    expect(report.direct).toEqual([
      reviewAddress,
      { kind: "skill", name: "git", sourceRegistrationId: personal },
    ]);
  });

  it("suggests a reference by label even when another source shares the label", () => {
    const catalog = catalogOf(entries);
    const clashing = {
      ...catalog,
      sources: (catalog.sources ?? []).map((source) => ({
        ...source,
        labelOrigin: "clashing" as const,
      })),
    };
    const [finding] = resolveProfile(profileOf(["review"]), team, clashing, file).findings;
    expect(finding?.remedy).toContain("such as team:skill:review.");
  });

  it.each([
    [
      "a bare name",
      "review",
      "profile-member-reference-invalid",
      "Member review is not a resource reference.",
      "Write source:kind:name with the source's label, as tack catalog prints it, such as team:skill:review.",
      [reviewAddress],
    ],
    [
      "a source:name without its kind",
      "team:review",
      "profile-member-reference-invalid",
      "Member team:review is not a resource reference.",
      "Write source:kind:name with the source's label, as tack catalog prints it, such as team:skill:review.",
      [reviewAddress],
    ],
    [
      "a kind Tack does not deliver, such as command",
      "team:command:review",
      "profile-member-reference-invalid",
      "Member team:command:review is not a resource reference.",
      "Write source:kind:name with the source's label, as tack catalog prints it, such as team:skill:review.",
      [reviewAddress],
    ],
    [
      "a registration ID for its source",
      `${team}:skill:review`,
      "profile-member-reference-invalid",
      `Member ${team}:skill:review names its source by registration ID, which only this machine knows.`,
      "Write source:kind:name with the source's label, as tack catalog prints it, such as team:skill:review.",
      [reviewAddress],
    ],
    [
      "the old label of its own source",
      "platform:skill:review",
      "profile-member-source-renamed",
      "Member platform:skill:review names source platform, which no source the check sees has, while this source, team, holds skill review.",
      "If team was named platform before, write team:skill:review; otherwise register platform, or add its folder to a check by path.",
      undefined,
    ],
    [
      "a source nothing registers",
      "absent:skill:lint",
      "profile-source-unregistered",
      "Required source absent is not registered and healthy.",
      "For source-based use, register the available source named absent; check does not fetch it. A bundle may provide it later.",
      undefined,
    ],
    [
      "a kind its source does not hold under that name",
      "team:agent:review",
      "profile-member-missing",
      "Member team:agent:review is missing in its owning source.",
      "Repair review in its owning source or edit this member; a different source never substitutes for it.",
      undefined,
    ],
  ] as const)("refuses %s at its line", (_case, member, code, message, remedy, candidates) => {
    const report = resolveProfile(
      profileOf(["personal:skill:git", member]),
      team,
      catalogOf(entries),
      file,
    );
    expect(report.findings).toEqual([
      {
        code,
        category: "linkage",
        severity: "error",
        file,
        field: "members[1]",
        message,
        remedy,
        ...(candidates === undefined ? {} : { candidates }),
      },
    ]);
  });
});

it("names a member's blocked dependency by the reference its metadata writes", () => {
  const report = resolveProfile(
    profileOf(["team:skill:review"]),
    team,
    catalogOf([skill(team, "review", { dependencies: needsGit })]),
    file,
  );
  expect(report.findings).toEqual([
    expect.objectContaining({
      code: "profile-required-missing",
      message: "skill review needs team:skill:git: required-missing.",
      remedy: expect.stringMatching(/^Repair team:skill:git and /),
    }),
  ]);
});

describe("profile inventory collisions", () => {
  it.each([
    [
      "two members",
      [skill(team, "review"), skill(personal, "review")],
      ["team:skill:review", "personal:skill:review"],
      "team:skill:review and personal:skill:review share the name skill:review",
      "members[1]",
    ],
    [
      "a member and another member's dependency",
      [
        skill(team, "review", { dependencies: needsGit }),
        skill(team, "git"),
        // A default twin inside the inventory is a collision, never also a twin warning.
        skill(personal, "git", { activation: "default" }),
      ],
      ["team:skill:review", "personal:skill:git"],
      "personal:skill:git and team:skill:git share the name skill:git",
      "members[0]",
    ],
  ] as const)(
    "reports %s that share a kind and name as an error",
    (_case, entries, members, message, field) => {
      const report = resolveProfile(profileOf(members), team, catalogOf(entries), file);
      expect(report.findings).toEqual([
        {
          code: "profile-inventory-collision",
          category: "linkage",
          severity: "error",
          file,
          field,
          message: `${message}: no harness folder can hold both, so sync would link neither.`,
          remedy:
            "Keep one of them in this profile: remove the member, or the dependency that requires it.",
          candidates: expect.any(Array),
        },
      ]);
      expect(report.linkage).toBe("incomplete");
    },
  );
});

describe("profile dependency twins", () => {
  it.each([
    ["by project activation", { activation: "default" }],
    ["by user activation only", { userActivation: "default" }],
  ] as const)(
    "warns when a required resource has a twin selected %s, at the member that requires it",
    (_case, twin) => {
      const report = resolveProfile(
        profileOf(["team:skill:deploy", "team:skill:review"]),
        team,
        catalogOf([
          skill(team, "deploy"),
          skill(team, "review", { dependencies: needsGit }),
          skill(team, "git"),
          skill(personal, "git", twin),
        ]),
        file,
      );
      expect(report.findings).toEqual([
        {
          code: "profile-dependency-twin",
          category: "linkage",
          severity: "warning",
          file,
          field: "members[1]",
          message:
            "Required team:skill:git shares its name with personal:skill:git, selected by default: where that twin is selected, sync links neither.",
          remedy: "List team:skill:git as a member: a member wins over a default twin.",
          candidates: [
            { kind: "skill", name: "git", sourceRegistrationId: team },
            { kind: "skill", name: "git", sourceRegistrationId: personal },
          ],
        },
      ]);
      expect(report.linkage).toBe("complete");
    },
  );

  it.each([
    [
      "the dependency is listed as a member",
      ["team:skill:review", "team:skill:git"],
      skill(personal, "git", { activation: "default" }),
    ],
    ["the twin is opt-in everywhere", ["team:skill:review"], skill(personal, "git")],
    [
      "the twin is a built-in skill",
      ["team:skill:review"],
      skill(release, "git", { activation: "default", origin: "builtin" }),
    ],
  ] as const)("stays silent when %s", (_case, members, twin) => {
    const report = resolveProfile(
      profileOf(members),
      team,
      catalogOf([skill(team, "review", { dependencies: needsGit }), skill(team, "git"), twin]),
      file,
    );
    expect(report.findings).toEqual([]);
  });
});
