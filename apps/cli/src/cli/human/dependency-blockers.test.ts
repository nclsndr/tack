import { expect, it } from "vitest";
import { dependencyBlockerSentences } from "./dependency-blockers.ts";
import { styleOf } from "./human.test-support.ts";

const team = "11111111-1111-4111-8111-111111111111";
const me = "22222222-2222-4222-8222-222222222222";

const addresses = [
  { kind: "skill", name: "review", sourceRegistrationId: me },
  { kind: "skill", name: "review", sourceRegistrationId: team },
  { kind: "skill", name: "lint", sourceRegistrationId: team },
] as const;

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

const lint = { kind: "skill", name: "lint", sourceRegistrationId: team } as const;
const notes = { kind: "skill", name: "notes", sourceRegistrationId: me } as const;
const namespace = { _tag: "project", projectName: "demo" } as const;
const sentences = (reason: string, dependency: object) =>
  dependencyBlockerSentences(
    {
      blockers: [
        {
          _tag: reason,
          dependency: { kind: "skill", name: "notes", ...dependency },
          requester: lint,
          // The excluded resource that only `required-excluded` carries.
          ...(reason === "required-excluded" ? { excluded: notes } : {}),
        },
      ],
      members: [lint],
      namespace,
    },
    labelled,
  );

it.each([
  [
    "required-missing",
    "team",
    "lint needs team:skill:notes, which team does not provide. Correct the name or the source of the dependency.",
  ],
  [
    "required-quarantined",
    "me",
    "lint needs me:skill:notes, which is quarantined. Run tack catalog to see why, then fix it.",
  ],
  [
    "required-excluded",
    "me",
    "lint needs me:skill:notes, which is excluded. Run tack pick include me:skill:notes --project demo.",
  ],
  [
    "required-source-undeclared",
    "me",
    "lint needs me:skill:notes, from a source that team does not declare. Add me to depends-on in the tack.yaml of team.",
  ],
  [
    "required-source-unregistered",
    "base",
    "lint needs base:skill:notes, from a source that is not registered. Run tack source add with its path.",
  ],
  [
    "required-ambiguous",
    "base",
    "lint needs base:skill:notes, which several sources named base provide. Give each source named base its own name in its tack.yaml.",
  ],
] as const)("says why %s blocks and how to lift it", (reason, source, expected) => {
  expect(sentences(reason, { source })).toEqual([expected]);
});

it.each([
  [
    ["/sources/base"],
    "lint needs base:skill:notes, from a source Tack cannot read. A registered source is unhealthy, so its label is unknown. Run tack source check /sources/base to see what to fix in it.",
  ],
  [
    ["/sources/base", "/sources/other"],
    "lint needs base:skill:notes, from a source Tack cannot read. Registered sources are unhealthy, so their labels are unknown. Run tack source check /sources/base and tack source check /sources/other to see what to fix in them.",
  ],
] as const)(
  "points a dependency on an unreadable source at tack source check of %j",
  (unhealthySources, expected) => {
    expect(
      dependencyBlockerSentences(
        {
          blockers: [
            {
              _tag: "required-source-unhealthy",
              dependency: { kind: "skill", name: "notes", source: "base" },
              requester: lint,
              unhealthySources,
            },
          ],
          members: [lint],
          namespace,
        },
        labelled,
      ),
    ).toEqual([expected]);
  },
);

it("names the state directory the operator chose in the command of a sentence", () => {
  expect(
    dependencyBlockerSentences(
      {
        blockers: [
          {
            _tag: "required-quarantined",
            dependency: { kind: "skill", name: "notes", source: "me" },
            requester: lint,
          },
        ],
        members: [lint],
        namespace,
      },
      { ...labelled, stateDirectory: "/state" },
    ),
  ).toEqual([
    "lint needs me:skill:notes, which is quarantined. Run tack --state-dir /state catalog to see why, then fix it.",
  ]);
});

it("names the rename that may explain an edge to a label no source carries", () => {
  expect(
    dependencyBlockerSentences(
      {
        blockers: [
          {
            _tag: "required-source-undeclared",
            dependency: { kind: "skill", name: "notes", source: "old" },
            requester: lint,
            ownMatch: true,
          },
        ],
        members: [lint],
        namespace,
      },
      labelled,
    ),
  ).toEqual([
    "lint needs old:skill:notes, from old, a label no registered source carries, while team holds a skill named notes. If team was named old before, write team:skill:notes; otherwise add old to depends-on in the tack.yaml of team.",
  ]);
});

it("names the user namespace and the requester's source, and ignores a subject without blockers", () => {
  expect(
    dependencyBlockerSentences(
      {
        blockers: [
          {
            _tag: "required-excluded",
            dependency: { kind: "skill", name: "notes", source: "me" },
            requester: lint,
            excluded: notes,
          },
        ],
        members: [],
        namespace: { _tag: "user" },
      },
      labelled,
    ),
  ).toEqual([
    "lint needs me:skill:notes, which is excluded. Run tack pick include me:skill:notes --user.",
  ]);
  expect(
    dependencyBlockerSentences(
      {
        blockers: [
          {
            _tag: "required-source-undeclared",
            dependency: { kind: "skill", name: "notes", source: "me" },
            requester: lint,
          },
        ],
        members: [],
        namespace: { _tag: "user" },
      },
      labelled,
    )[0],
  ).toContain("that team does not declare");
  expect(dependencyBlockerSentences({ members: [] }, labelled)).toEqual([]);
  expect(dependencyBlockerSentences(undefined, labelled)).toEqual([]);
});
