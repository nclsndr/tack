import { expect, it } from "vitest";
import { adapterDescriptors } from "./adapter.ts";
import {
  disableEffect,
  folderReaders,
  harnessLinkFolders,
  isKeptLink,
  keptAdapters,
  deliversKind,
  deliversKindTo,
  hookSettingsPath,
  managedLinkDestinationPath,
  sharedHookSettingsPath,
  resourceDirectory,
  resourceName,
} from "./adapter-layout.ts";

const targets = [
  { _tag: "user", canonicalPath: "/home/operator" },
  { _tag: "project-root", canonicalPath: "/work/repo" },
] as const;

const kinds = ["skill", "agent"] as const;

it("derives delivery from adapter directories: every adapter links skills, some agents", () => {
  const delivering = (kind: (typeof kinds)[number]) =>
    targets.map((target) =>
      adapterDescriptors
        .filter((descriptor) => deliversKind(descriptor, target, kind))
        .map((descriptor) => descriptor.id),
    );

  expect(delivering("skill")).toEqual(
    targets.map(() => adapterDescriptors.map((descriptor) => descriptor.id)),
  );
  expect(delivering("agent")).toEqual(targets.map(() => ["claude"]));
});

it("derives every directory and destination from one adapter and target layout", () => {
  const [user, project] = targets;

  expect(resourceDirectory("claude", user, "skill")).toBe("/home/operator/.claude/skills");
  expect(resourceDirectory("codex", project, "skill")).toBe("/work/repo/.agents/skills");
  expect(resourceDirectory("cursor", project, "skill")).toBe("/work/repo/.cursor/skills");
  expect(resourceDirectory("claude", user, "agent")).toBe("/home/operator/.claude/agents");
  expect(resourceDirectory("cursor", user, "agent")).toBeUndefined();
  expect(resourceName({ kind: "skill", name: "review" })).toBe("review");
  expect(resourceName({ kind: "agent", name: "reviewer" })).toBe("reviewer.md");
  expect(
    managedLinkDestinationPath({
      adapter: "claude",
      address: { kind: "agent", name: "reviewer" },
      target: project,
    }),
  ).toBe("/work/repo/.claude/agents/reviewer.md");
  expect(
    managedLinkDestinationPath({
      adapter: "claude",
      address: { kind: "skill", name: "review" },
      target: { _tag: "user", canonicalPath: "/" },
    }),
  ).toBe("/.claude/skills/review");
});

it.each([
  ["claude", "user", "agent", "/home/operator/.claude/agents"],
  ["claude", "project-root", "agent", "/work/repo/.claude/agents"],
  ["cline", "user", "skill", "/home/operator/.cline/skills"],
  ["cline", "project-root", "skill", "/work/repo/.cline/skills"],
  ["copilot", "user", "skill", "/home/operator/.copilot/skills"],
  ["copilot", "project-root", "skill", "/work/repo/.github/skills"],
  ["gemini", "user", "skill", "/home/operator/.gemini/skills"],
  ["gemini", "project-root", "skill", "/work/repo/.gemini/skills"],
  ["opencode", "user", "skill", "/home/operator/.config/opencode/skills"],
  ["opencode", "project-root", "skill", "/work/repo/.opencode/skills"],
  ["pi", "user", "skill", "/home/operator/.pi/agent/skills"],
  ["pi", "project-root", "skill", "/work/repo/.pi/skills"],
] as const)(
  "places %s %s %s links in the harness's native folder",
  (adapter, tag, kind, directory) => {
    const target = targets.find((candidate) => candidate._tag === tag) ?? targets[0];

    expect(resourceDirectory(adapter, target, kind)).toBe(directory);
  },
);

it("gives every adapter folders of its own, so no two adapters plan the same link", () => {
  const folders = harnessLinkFolders(targets);

  expect(new Set(folders).size).toBe(folders.length);
});

it("refuses to place a managed link for a kind the adapter does not deliver", () => {
  expect(() =>
    managedLinkDestinationPath({
      adapter: "cursor",
      address: { kind: "agent", name: "reviewer" },
      target: targets[0],
    }),
  ).toThrow("Managed-link evidence requires a supported adapter destination.");
});

it("lists every folder that may hold managed links for the user and each project root", () => {
  expect(
    harnessLinkFolders([
      { _tag: "user", canonicalPath: "/home/ada" },
      { _tag: "project-root", canonicalPath: "/work/demo" },
    ]),
  ).toEqual([
    "/home/ada/.claude/skills",
    "/home/ada/.claude/agents",
    "/home/ada/.cline/skills",
    "/home/ada/.agents/skills",
    "/home/ada/.copilot/skills",
    "/home/ada/.cursor/skills",
    "/home/ada/.gemini/skills",
    "/home/ada/.config/opencode/skills",
    "/home/ada/.pi/agent/skills",
    "/work/demo/.claude/skills",
    "/work/demo/.claude/agents",
    "/work/demo/.cline/skills",
    "/work/demo/.agents/skills",
    "/work/demo/.github/skills",
    "/work/demo/.cursor/skills",
    "/work/demo/.gemini/skills",
    "/work/demo/.opencode/skills",
    "/work/demo/.pi/skills",
  ]);
});

const project = { _tag: "project-root" } as const;
const user = { _tag: "user" } as const;
const linkOf = (
  adapter: Parameters<typeof folderReaders>[0]["adapter"],
  kind: Parameters<typeof folderReaders>[0]["address"]["kind"],
  target: typeof project | typeof user = project,
) => ({ adapter, address: { kind }, target });

it.each([
  {
    link: linkOf("codex", "skill"),
    readers: ["codex", "copilot", "cursor", "gemini", "opencode", "pi"],
  },
  {
    link: linkOf("codex", "skill", user),
    readers: ["codex", "copilot", "cursor", "gemini", "opencode", "pi"],
  },
  {
    link: linkOf("claude", "skill"),
    readers: ["claude", "cline", "copilot", "cursor", "opencode"],
  },
  // Cline and Copilot CLI read `.claude/skills` in a project, not in the home.
  { link: linkOf("claude", "skill", user), readers: ["claude", "cursor", "opencode"] },
  { link: linkOf("cursor", "skill"), readers: ["cursor"] },
  { link: linkOf("claude", "agent"), readers: ["claude"] },
  { link: linkOf("claude", "agent", user), readers: ["claude"] },
] as const)(
  "names the readers of the $link.target._tag folder of $link.adapter's $link.address.kind",
  ({ link, readers }) => {
    expect(folderReaders(link)).toEqual(readers);
  },
);

const codexSkill = linkOf("codex", "skill");
const claudeAgent = linkOf("claude", "agent");

it.each([
  {
    case: "other enabled adapters read its folder, which keep it",
    link: codexSkill,
    disabled: "codex",
    enabled: ["codex", "cursor", "pi"],
    effect: { _tag: "kept", by: ["cursor", "pi"] },
  },
  {
    case: "no other enabled adapter reads its folder, so it goes",
    link: codexSkill,
    disabled: "codex",
    enabled: ["claude", "codex"],
    effect: { _tag: "removed" },
  },
  {
    case: "only its own adapter reads a folder of that kind, so it goes",
    link: claudeAgent,
    disabled: "claude",
    enabled: ["claude", "cursor"],
    effect: { _tag: "removed" },
  },
  {
    case: "a home folder another harness reads only in a project goes",
    link: linkOf("claude", "skill", user),
    disabled: "claude",
    enabled: ["claude", "cline", "copilot"],
    effect: { _tag: "removed" },
  },
  {
    case: "a link already kept stays while another reader remains",
    link: codexSkill,
    disabled: "cursor",
    enabled: ["cursor", "opencode"],
    effect: { _tag: "kept", by: ["opencode"] },
  },
  {
    case: "a link already kept goes with its last reader",
    link: codexSkill,
    disabled: "cursor",
    enabled: ["cursor"],
    effect: { _tag: "removed" },
  },
  {
    case: "the disabled adapter does not read its folder, so it is untouched",
    link: codexSkill,
    disabled: "claude",
    enabled: ["claude"],
    effect: { _tag: "untouched" },
  },
  {
    case: "the adapter that placed it stays enabled, so it is untouched",
    link: codexSkill,
    disabled: "cursor",
    enabled: ["codex", "cursor"],
    effect: { _tag: "untouched" },
  },
] as const)("on disable, $case", ({ link, disabled, enabled, effect }) => {
  expect(disableEffect(link, disabled, enabled)).toEqual(effect);
});

it.each([
  { case: "its adapter is off and another reads its folder", enabled: ["cursor"], kept: true },
  { case: "its adapter is off and no other reads its folder", enabled: ["claude"], kept: false },
  { case: "its own adapter is on", enabled: ["codex", "cursor"], kept: false },
] as const)("a link is kept when $case", ({ enabled, kept }) => {
  expect(isKeptLink(codexSkill, enabled)).toBe(kept);
});

it("names the disabled adapters kept on one target, who keeps each and its kept kinds", () => {
  expect(
    keptAdapters(
      [
        linkOf("claude", "skill"),
        linkOf("codex", "skill"),
        linkOf("codex", "skill"),
        linkOf("claude", "agent"),
        linkOf("gemini", "skill"),
      ],
      ["cursor", "gemini", "opencode"],
    ),
  ).toEqual([
    { adapter: "claude", by: ["cursor", "opencode"], kinds: ["skill"] },
    { adapter: "codex", by: ["cursor", "gemini", "opencode"], kinds: ["skill"] },
  ]);
  expect(keptAdapters([linkOf("claude", "skill", user)], ["cline", "copilot"])).toEqual([]);
});

it("writes a project's Codex hooks into its shared hook file only while its project hooks are on", () => {
  const [home, repo] = targets;
  // Codex reads project hooks only from a file a team may commit, so it takes none by default.
  expect(hookSettingsPath("codex", repo)).toBeUndefined();
  expect(deliversKindTo("codex", repo, "hook")).toBe(false);
  expect(hookSettingsPath("codex", repo, ["codex"])).toBe("/work/repo/.codex/hooks.json");
  expect(deliversKindTo("codex", repo, "hook", ["codex"])).toBe(true);
  // The user's file and Claude Code's per-person project file are the same either way.
  expect(hookSettingsPath("codex", home, ["codex"])).toBe("/home/operator/.codex/hooks.json");
  expect(sharedHookSettingsPath("codex", home)).toBeUndefined();
  expect(hookSettingsPath("claude", repo, ["claude"])).toBe(
    "/work/repo/.claude/settings.local.json",
  );
  expect(sharedHookSettingsPath("claude", repo)).toBeUndefined();
  // A shared hook file never turns on a kind that is not a hook.
  expect(deliversKindTo("codex", repo, "agent", ["codex"])).toBe(false);
});
