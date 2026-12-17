import { describe, expect, it } from "vitest";
import { bundleSourceLabel } from "../bundles/bundle-registration.ts";
import { planBundleRevisions, unusedBundleSources, withoutBundleRevisions } from "./bundle-use.ts";
import { emptyState, type State } from "./state-schema.ts";
import type { LinkEvidence } from "../links/link-record-schema.ts";
import type { SourceRegistration } from "../sources/source-schema.ts";

const ids = {
  owner: "11111111-1111-4111-8111-111111111111",
  sibling: "22222222-2222-4222-8222-222222222222",
  later: "33333333-3333-4333-8333-333333333333",
  registered: "44444444-4444-4444-8444-444444444444",
};

const bundled = (id: string, identity: string, sourceKey: string): SourceRegistration => ({
  id,
  canonicalPath: `/home/ada/state/bundles/${identity}/sources/${sourceKey}`,
  bundle: { identity, sourceKey, bindings: {}, sourceKeys: {}, files: [] },
});

const first = "a".repeat(64);
const second = "b".repeat(64);

/** Two sources of a first revision, one of a later one, and a registered source, nothing used. */
const base: State = {
  ...emptyState(),
  data: {
    ...emptyState().data,
    sources: [
      bundled(ids.owner, first, "tools"),
      bundled(ids.sibling, first, "team"),
      bundled(ids.later, second, "tools"),
      { id: ids.registered, canonicalPath: "/work/tools" },
    ],
    projects: [
      {
        name: "app",
        gitCommonDirectory: "/work/app/.git",
        roots: ["/work/app"],
        removingRoots: [],
      },
    ],
  },
};

const lint = { kind: "skill", name: "lint", sourceRegistrationId: ids.sibling } as const;
const projectRoot = {
  _tag: "project-root",
  projectName: "app",
  canonicalPath: "/work/app",
} as const;
const link: LinkEvidence = {
  destinationPath: "/work/app/.claude/skills/lint",
  sourceDirectoryPath: `/home/ada/state/bundles/${first}/sources/team/skills/lint`,
  resource: lint,
  target: projectRoot,
  delivery: { _tag: "harness", adapter: "claude" },
};
const other: LinkEvidence = {
  ...link,
  resource: { ...lint, sourceRegistrationId: ids.registered },
  sourceDirectoryPath: "/work/tools/skills/lint",
};
const layer = { sourceRegistrationId: ids.sibling, profileName: "ci" };
const application = {
  namespace: { _tag: "project", projectName: "app" },
  profileName: "ci",
  direct: [],
  targets: ["/work/app"],
} as const;

const withData = (data: Partial<State["data"]>): State => ({
  ...base,
  data: { ...base.data, ...data },
});
const withProject = (project: Partial<State["data"]["projects"][number]>): State =>
  withData({ projects: base.data.projects.map((one) => ({ ...one, ...project })) });

it("names every source of each bundle revision that nothing uses, and never a registered one", () => {
  expect(unusedBundleSources(base)).toEqual([ids.owner, ids.sibling, ids.later]);
  expect(unusedBundleSources(emptyState())).toEqual([]);
});

it.each([
  [
    "a fixed application of its profile",
    withData({
      profileApplications: [{ ...application, sourceRegistrationId: ids.sibling, inventory: [] }],
    }),
  ],
  [
    "a fixed application with one of its resources in the inventory",
    withData({
      profileApplications: [
        { ...application, sourceRegistrationId: ids.registered, inventory: [lint] },
      ],
    }),
  ],
  ["an include for the user", withData({ userChoices: [{ address: lint, decision: "include" }] })],
  ["an include in a project", withProject({ choices: [{ address: lint, decision: "include" }] })],
  ["an enabled profile for the user", withData({ userProfileLayers: [layer] })],
  ["an enabled profile in a project", withProject({ profileLayers: [layer] })],
  [
    "a docs attachment of one of its folders",
    withProject({
      extensions: { docs: { attachments: [{ sourceRegistrationId: ids.sibling, name: "guide" }] } },
    }),
  ],
  ["a link Tack made or owes the removal of", withData({ links: [link] })],
  ["a journal entry", withData({ journal: [{ _tag: "create", link }] })],
  [
    "the previous link of a journal replacement",
    withData({ journal: [{ _tag: "replace", link: other, previous: link }] }),
  ],
  [
    "a settings entry record of one of its hooks",
    withData({
      settingsEntries: [
        {
          settingsPath: "/work/app/.claude/settings.local.json",
          adapter: "claude",
          target: projectRoot,
          resource: { kind: "hook", name: "fmt", sourceRegistrationId: ids.sibling },
          entries: [
            { event: "PostToolUse", group: { hooks: [{ type: "command", command: "fmt" }] } },
          ],
        },
      ],
    }),
  ],
])("counts %s as a use of the whole revision", (_use, state) => {
  expect(unusedBundleSources(state)).toEqual([ids.later]);
});

describe("what a command does with the bundle revisions", () => {
  const kept = (state: State, before = base) =>
    planBundleRevisions(before, state)?.kept.find(({ identity }) => identity === first);

  it("removes each one nothing refers to, whole, with its labels and its excludes", () => {
    const state = withData({ userChoices: [{ address: lint, decision: "exclude" }] });
    const plan = planBundleRevisions(base, state, second);
    expect(plan).toEqual({
      removed: [
        {
          identity: first,
          path: `/home/ada/state/bundles/${first}`,
          sources: [
            {
              registrationId: ids.owner,
              label: bundleSourceLabel({ identity: first, sourceKey: "tools" }),
            },
            {
              registrationId: ids.sibling,
              label: bundleSourceLabel({ identity: first, sourceKey: "team" }),
            },
          ],
          excludes: [{ address: lint, decision: "exclude", namespace: { _tag: "user" } }],
        },
      ],
      kept: [],
    });
    const after = withoutBundleRevisions(state, new Set([first]));
    expect(after.data.sources.map(({ id }) => id)).toEqual([ids.later, ids.registered]);
    expect(after.data.userChoices).toEqual([]);
  });

  it("has nothing to say when no revision goes and the command ends no use", () => {
    const used = withData({ userProfileLayers: [layer] });
    expect(planBundleRevisions(used, used, second)).toBeUndefined();
    expect(planBundleRevisions(emptyState(), emptyState())).toBeUndefined();
  });

  it("names one that keeps another use when the command ends one, each use once", () => {
    const before = withData({ userProfileLayers: [layer], links: [link] });
    expect(kept(withData({ userProfileLayers: [layer] }), before)?.uses).toEqual([
      { _tag: "profile-layer", namespace: { _tag: "user" }, profileName: "ci" },
    ]);
    const both = withData({
      profileApplications: [
        { ...application, sourceRegistrationId: ids.owner, inventory: [lint, lint] },
      ],
    });
    expect(kept(both, withData({ ...both.data, links: [link] }))?.uses).toEqual([
      { _tag: "fixed-application", namespace: application.namespace, profileName: "ci" },
    ]);
  });

  it("names one that only an earlier delivery refers to, whatever the command ends", () => {
    const owed = withData({ links: [{ ...link, removal: { cause: "clean" }, pendingOnly: true }] });
    expect(kept(owed, owed)?.uses).toEqual([
      { _tag: "pending-removal", destinationPath: link.destinationPath },
    ]);
  });
});

it("does not count an exclude as a use", () => {
  expect(
    unusedBundleSources(withData({ userChoices: [{ address: lint, decision: "exclude" }] })),
  ).toEqual([ids.owner, ids.sibling, ids.later]);
});

it("frees the names but keeps the files for the hook entry of a project no longer registered", () => {
  const record = {
    settingsPath: "/work/gone/.claude/settings.local.json",
    adapter: "claude",
    target: { _tag: "project-root", projectName: "gone", canonicalPath: "/work/gone" },
    resource: { kind: "hook", name: "fmt", sourceRegistrationId: ids.sibling },
    entries: [{ event: "PostToolUse", group: { hooks: [{ type: "command", command: "fmt" }] } }],
  } as const;
  const state = withData({ settingsEntries: [record] });
  expect(unusedBundleSources(state)).toEqual([ids.owner, ids.sibling, ids.later]);
  expect(planBundleRevisions(state, state, second)).toEqual({
    removed: [],
    kept: [
      {
        identity: first,
        path: `/home/ada/state/bundles/${first}`,
        uses: [{ _tag: "hook-entry", settingsPath: record.settingsPath, hook: "fmt" }],
      },
    ],
  });
});
