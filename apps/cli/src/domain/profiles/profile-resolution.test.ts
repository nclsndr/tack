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

const profileOf = (members: Profile["members"]): Profile => ({
  version: 1,
  name: "core",
  "depends-on": ["personal"],
  members,
});

const needsGit = [{ kind: "skill", name: "git" }] as const;
const file = "/sources/team/profiles/core.yaml";

describe("profile inventory collisions", () => {
  it.each([
    [
      "two members",
      [skill(team, "review"), skill(personal, "review")],
      ["review", { name: "review", source: "personal" }],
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
      ["review", { name: "git", source: "personal" }],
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
        profileOf(["deploy", "review"]),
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
      ["review", "git"],
      skill(personal, "git", { activation: "default" }),
    ],
    ["the twin is opt-in everywhere", ["review"], skill(personal, "git")],
    [
      "the twin is a built-in skill",
      ["review"],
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
