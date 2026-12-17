import { expect, it } from "vitest";
import { partialCauseDiagnostic } from "../../cli/envelope/partial-causes.ts";
import type { NamespaceDependencyResolution } from "../../domain/reconciliation/reconciliation-schema.ts";
import {
  concernsSource,
  reconciliationPlanCauses,
  removalCauses,
  resolutionCauses,
  selectionRootCauses,
  type PartialCause,
} from "./partial-cause.ts";

const address = {
  kind: "skill",
  name: "review",
  sourceRegistrationId: "11111111-1111-4111-8111-111111111111",
} as const;
const namespace = { _tag: "project", projectName: "demo" } as const;

const causesOf = (blocker: "requested-missing" | "requested-quarantined") =>
  resolutionCauses([
    {
      namespace,
      resolution: { groups: [], requestBlockers: [{ _tag: blocker, address }] },
    } satisfies NamespaceDependencyResolution,
  ]);

it.each([
  ["requested-missing", "missing"],
  ["requested-quarantined", "quarantined"],
] as const)("reports a %s request as %s, never as another reason", (blocker, reason) => {
  expect(causesOf(blocker)).toEqual([
    { code: "unresolved-choice", subject: { address, namespace, reason } },
  ]);
});

it("names what an unresolved include lacks in its message", () => {
  const [missing] = causesOf("requested-missing");
  expect(partialCauseDiagnostic(missing!).message).toBe(
    "An include choice names a resource that the catalog cannot provide.",
  );
});

it("names the generated skill that is stale in its message", () => {
  for (const name of ["tack-guidance-tk", "team-handbook-guidance-tk"])
    expect(
      partialCauseDiagnostic({
        code: "generated-skill-stale",
        subject: { namespace: { _tag: "user" }, name, path: `/state/generated/user/${name}` },
      }).message,
    ).toBe(
      `The ${name} skill Tack generated is missing or no longer matches what it is written from. Run \`tack sync\` to rewrite it.`,
    );
});

it("names each missing root and each unhealthy root with its issue", () => {
  expect(
    selectionRootCauses({
      staleRoots: [{ canonicalPath: "/repo/gone", code: "root-missing", projectName: "demo" }],
      unhealthyRoots: [
        {
          canonicalPath: "/repo/file",
          code: "root-not-directory",
          message: "The root is a file.",
          projectName: "demo",
        },
      ],
    }),
  ).toEqual([
    { code: "root-missing", subject: { projectName: "demo", root: "/repo/gone" } },
    {
      code: "root-unhealthy",
      subject: {
        issue: { code: "root-not-directory", message: "The root is a file." },
        projectName: "demo",
        root: "/repo/file",
      },
    },
  ]);
});

it("names a link whose relative target cannot be derived with its address and destination", () => {
  const target = { _tag: "user", canonicalPath: "/home/operator" } as const;
  expect(
    reconciliationPlanCauses({
      kind: "skill-reconciliation-plan",
      namespaceResolutions: [],
      units: [
        {
          actions: [],
          adapter: "codex",
          collisions: [],
          conflicts: [
            {
              _tag: "relative-target-unavailable",
              address,
              destinationPath: "/home/operator/.agents/skills/review",
              sourceDirectoryPath: "D:/sources/review",
            },
          ],
          delivery: { agent: "unsupported", hook: "unsupported", skill: "delivered" },
          summary: {
            adopt: 0,
            blocked: 0,
            collision: 0,
            conflict: 1,
            create: 0,
            release: 0,
            remove: 0,
            retire: 0,
          },
          target,
        },
      ],
      version: 1,
    }),
  ).toEqual([
    {
      code: "relative-target-unavailable",
      subject: {
        adapter: "codex",
        target,
        address,
        destinationPath: "/home/operator/.agents/skills/review",
      },
    },
  ]);
});

it("keeps a docs mount whose removal did not apply as an owed removal", () => {
  const evidence = {
    owner: "docs" as const,
    projectName: "demo",
    root: "/repo",
    resource: {
      kind: "docs" as const,
      sourceRegistrationId: address.sourceRegistrationId,
      name: "notes",
    },
    destinationPath: "/repo/.tack/docs/notes",
    sourceDirectoryPath: "/sources/notes",
    relativeTarget: "../../../sources/notes",
  };
  const action = { action: "remove", evidence } as const;
  expect(
    removalCauses(
      [],
      [
        {
          actions: [],
          mountActions: [
            { _tag: "applied", action },
            { _tag: "skipped", action, reason: "recovery-pending" },
            { _tag: "failed", action, code: "filesystem-failure", message: "unlink failed" },
          ],
        },
      ],
    ),
  ).toEqual([
    {
      code: "removal-skipped",
      subject: { destinationPath: "/repo/.tack/docs/notes", reason: "recovery-pending" },
    },
    {
      code: "removal-failed",
      subject: { destinationPath: "/repo/.tack/docs/notes", reason: "unlink failed" },
    },
  ]);
});

type Address = {
  readonly kind: "skill";
  readonly name: string;
  readonly sourceRegistrationId: string;
};
const other: Address = { ...address, sourceRegistrationId: "22222222-2222-4222-8222-222222222222" };
const issue = { code: "source-unreadable", message: "Unreadable." };

it.each<readonly [string, (source: Address) => PartialCause]>([
  [
    "catalog-quarantined",
    (source) => ({
      code: "catalog-quarantined",
      subject: {
        candidatePath: "/source/skills/review",
        issue,
        sourcePath: "/source",
        sourceRegistrationId: source.sourceRegistrationId,
      },
    }),
  ],
  [
    "source-unhealthy",
    (source) => ({
      code: "source-unhealthy",
      subject: {
        issue,
        registration: { id: source.sourceRegistrationId, canonicalPath: "/source" },
      },
    }),
  ],
  [
    "dependency-blocked",
    (source) => ({
      code: "dependency-blocked",
      subject: { blockers: [], members: [address, source], namespace },
    }),
  ],
  [
    "unresolved-choice",
    (source) => ({
      code: "unresolved-choice",
      subject: { address: source, namespace, reason: "missing" },
    }),
  ],
  [
    "project-exclude-linked-for-user",
    (source) => ({
      code: "project-exclude-linked-for-user",
      subject: { address: source, projectName: "demo" },
    }),
  ],
])("keeps a %s cause for a source filter only when it names that source", (_code, causeOf) => {
  const named = other.sourceRegistrationId;
  expect(concernsSource(causeOf(other), named)).toBe(true);
  expect(concernsSource(causeOf(address), named)).toBe(false);
});

it("keeps a cause that names no source for every source filter", () => {
  expect(
    concernsSource(
      { code: "root-missing", subject: { projectName: "demo", root: "/demo" } },
      other.sourceRegistrationId,
    ),
  ).toBe(true);
});
