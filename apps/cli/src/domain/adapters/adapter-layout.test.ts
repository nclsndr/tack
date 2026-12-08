import { expect, it } from "vitest";
import { adapterDescriptors } from "./adapter.ts";
import {
  adaptersKeepingLink,
  folderReaders,
  harnessLinkFolders,
  isKeptLink,
  deliversKind,
  managedLinkDestinationPath,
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

it("names the adapters whose harness reads a folder another adapter links into", () => {
  expect(folderReaders("codex", "skill")).toEqual([
    "codex",
    "copilot",
    "cursor",
    "gemini",
    "opencode",
    "pi",
  ]);
  expect(folderReaders("claude", "skill")).toEqual([
    "claude",
    "cline",
    "copilot",
    "cursor",
    "opencode",
  ]);
  expect(folderReaders("cursor", "skill")).toEqual(["cursor"]);
  expect(folderReaders("claude", "agent")).toEqual(["claude"]);
  expect(folderReaders("cursor", "command")).toEqual(["cursor"]);
});

const codexSkill = { adapter: "codex", address: { kind: "skill" } } as const;
const cursorCommand = { adapter: "cursor", address: { kind: "command" } } as const;

it.each([
  {
    case: "other enabled adapters read its folder, which keep it",
    link: codexSkill,
    disabled: "codex",
    enabled: ["codex", "cursor", "pi"],
    kept: ["cursor", "pi"],
  },
  {
    case: "no other enabled adapter reads its folder, so it goes",
    link: codexSkill,
    disabled: "codex",
    enabled: ["claude", "codex"],
    kept: [],
  },
  {
    case: "only its own adapter reads a folder of that kind, so it goes",
    link: cursorCommand,
    disabled: "cursor",
    enabled: ["cursor", "opencode"],
    kept: [],
  },
  {
    case: "a link already kept stays while another reader remains",
    link: codexSkill,
    disabled: "cursor",
    enabled: ["cursor", "opencode"],
    kept: ["opencode"],
  },
  {
    case: "a link already kept goes with its last reader",
    link: codexSkill,
    disabled: "cursor",
    enabled: ["cursor"],
    kept: [],
  },
  {
    case: "the disabled adapter does not read its folder, so it is untouched",
    link: codexSkill,
    disabled: "claude",
    enabled: ["claude"],
    kept: undefined,
  },
  {
    case: "the adapter that placed it stays enabled, so it is untouched",
    link: codexSkill,
    disabled: "cursor",
    enabled: ["codex", "cursor"],
    kept: undefined,
  },
] as const)("on disable, $case", ({ link, disabled, enabled, kept }) => {
  expect(adaptersKeepingLink(link, disabled, enabled)).toEqual(kept);
});

it.each([
  { case: "its adapter is off and another reads its folder", enabled: ["cursor"], kept: true },
  { case: "its adapter is off and no other reads its folder", enabled: ["claude"], kept: false },
  { case: "its own adapter is on", enabled: ["codex", "cursor"], kept: false },
] as const)("a link is kept when $case", ({ enabled, kept }) => {
  expect(isKeptLink(codexSkill, enabled)).toBe(kept);
});
