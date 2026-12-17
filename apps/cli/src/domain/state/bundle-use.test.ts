import { expect, it } from "vitest";
import { unusedBundleSources } from "./bundle-use.ts";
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

it("does not count an exclude as a use", () => {
  expect(
    unusedBundleSources(withData({ userChoices: [{ address: lint, decision: "exclude" }] })),
  ).toEqual([ids.owner, ids.sibling, ids.later]);
});

it("does not count the settings entry record of a project that is no longer registered", () => {
  const record = {
    settingsPath: "/work/gone/.claude/settings.local.json",
    adapter: "claude",
    target: { _tag: "project-root", projectName: "gone", canonicalPath: "/work/gone" },
    resource: { kind: "hook", name: "fmt", sourceRegistrationId: ids.sibling },
    entries: [{ event: "PostToolUse", group: { hooks: [{ type: "command", command: "fmt" }] } }],
  } as const;
  expect(unusedBundleSources(withData({ settingsEntries: [record] }))).toEqual([
    ids.owner,
    ids.sibling,
    ids.later,
  ]);
});
