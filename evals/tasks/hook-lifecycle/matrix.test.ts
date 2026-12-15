import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CommandResult, TaskContext } from "../../src/contract.ts";
import { kit, kitManifest, mustRun, project, readText, writeHome } from "../extensions/machine.ts";
import { flat } from "../extensions/task-world.test-support.ts";
import { skillFile } from "../selection/machine.ts";
import {
  applyBundle,
  applyProfile,
  exportBundle,
  profileFile,
  profileManifest,
} from "../skill-deletion/machine.ts";
import { localContext } from "../task-context.test-support.ts";

/**
 * The matrix of the golden-path record `hook-lifecycle`: after each command, which harness settings
 * files still run the source's hooks. Every file also holds the operator's own hook and another
 * setting, which no command may change.
 */
const settingsFiles = {
  "claude user": "/world/home/.claude/settings.json",
  "claude project": `${project}/.claude/settings.local.json`,
  "codex user": "/world/home/.codex/hooks.json",
  "codex project": `${project}/.codex/hooks.json`,
} as const;
type SettingsFile = keyof typeof settingsFiles;
const userFiles: readonly SettingsFile[] = ["claude user", "codex user"];
const projectFiles: readonly SettingsFile[] = ["claude project", "codex project"];
const allFiles = [...userFiles, ...projectFiles];

const group = (command: string) => ({ hooks: [{ type: "command", command }] });
/** What a settings file holds: the operator's setting and hook, then these commands' hooks. */
const settings = (...commands: readonly string[]) => ({
  theme: "dark",
  hooks: { Stop: ["say done", ...commands].map(group) },
});
/** The source's hooks, by name: one is picked for the user and the other for the project. */
const hookCommands = { "user-note": "note-user", "project-note": "note-project" } as const;
const hookOf = (file: SettingsFile) =>
  userFiles.includes(file) ? hookCommands["user-note"] : hookCommands["project-note"];

const hookMember = "hook:project-note";

const syncAll = ["tack", "sync", "--all", "--apply"] as const;
const inProject = ["--project", "app"] as const;

/** How the project gets its hook: picks, also for the user, a fixed application of a profile or of a bundle. */
const selections = {
  picks: async (context: TaskContext) => {
    await mustRun(context, ["tack", "pick", "include", "agent-kit:hook:user-note", "--user"]);
    await mustRun(context, [
      "tack",
      "pick",
      "include",
      "agent-kit:hook:project-note",
      ...inProject,
    ]);
    await mustRun(context, syncAll);
  },
  profile: async (context: TaskContext) => {
    await mustRun(context, [...applyProfile, "--apply"]);
  },
  bundle: async (context: TaskContext) => {
    await exportBundle(context, 1);
    await writeHome(context, profileFile());
    await exportBundle(context, 2);
    await mustRun(context, ["tack", "source", "remove", "agent-kit", "--apply"]);
    await mustRun(context, [...applyBundle(1), "--force", "--apply"]);
  },
} as const;
type Selection = keyof typeof selections;

/** A machine with Claude Code and Codex on, whose source's hooks are in the settings files. */
async function hookWorld(selection: Selection) {
  const { context, close } = await localContext();
  try {
    await writeHome(context, {
      "agent-kit/tack.yaml": `${kitManifest}hooks:\n  - path: hooks\n${profileManifest}`,
      "agent-kit/skills/release-notes/SKILL.md": skillFile("release-notes", "Write the notes."),
      "agent-kit/skills/review-changes/SKILL.md": skillFile("review-changes", "Review a change."),
      ...Object.fromEntries(
        Object.entries(hookCommands).map(([name, command]) => [
          `agent-kit/hooks/${name}.json`,
          JSON.stringify({ description: "Note a stop.", hooks: { Stop: [group(command)] } }),
        ]),
      ),
      ...profileFile(hookMember),
      ...Object.fromEntries(
        Object.values(settingsFiles).map((path) => [
          path.replace("/world/home/", ""),
          JSON.stringify(settings()),
        ]),
      ),
    });
    await mustRun(context, ["git", "init", "--quiet", "--initial-branch", "main"]);
    await mustRun(context, ["tack", "init", "--adapter", "claude", "--adapter", "codex"]);
    await mustRun(context, ["tack", "source", "add", kit, "--apply"]);
    await mustRun(context, ["tack", "project", "add", "app", "--apply"]);
    // Codex reads project hooks only from a file the team may commit, so the person turns it on.
    await mustRun(context, ["tack", "project", "hooks", "enable", "codex", ...inProject]);
    await selections[selection](context);
    expect(await observed(context)).toEqual(
      expected(selection === "picks" ? allFiles : projectFiles),
    );
    return { context, close };
  } catch (error) {
    await close();
    throw error;
  }
}

/** Every settings file's content. */
const observed = async (context: TaskContext): Promise<Readonly<Record<string, unknown>>> =>
  Object.fromEntries(
    await Promise.all(
      Object.entries(settingsFiles).map(
        async ([file, path]) =>
          [file, JSON.parse((await readText(context, path)) ?? "null") as unknown] as const,
      ),
    ),
  );
/** The content of every settings file when only these still run the source's hook. */
const expected = (kept: readonly SettingsFile[]) =>
  Object.fromEntries(
    allFiles.map((file) => [file, kept.includes(file) ? settings(hookOf(file)) : settings()]),
  );

type Row = {
  /** The command, and what came before it when that decides the row. */
  after: string;
  selection: Selection;
  /** The source's change or earlier commands, which must succeed. */
  before?: (context: TaskContext) => Promise<unknown>;
  command: readonly string[];
  exitCode?: number;
  /** The settings files that still run the source's hook. */
  kept: readonly SettingsFile[];
  /** What the command must say about the hook entries, where the reference documents that it does. */
  says?: string;
};
const removePicks = async (context: TaskContext) => {
  await mustRun(context, ["tack", "pick", "remove", "agent-kit:hook:user-note", "--user"]);
  await mustRun(context, ["tack", "pick", "remove", "agent-kit:hook:project-note", ...inProject]);
};
const deleteHook = async (context: TaskContext) =>
  await mustRun(context, ["rm", `${kit}/hooks/project-note.json`]);
const removeProject = ["tack", "project", "remove", "app", "--apply"] as const;
/**
 * `source remove`, `project remove` and `adapter disable` keep the hook entries, as the reference
 * documents for now. Their rows change when the reference does.
 */
const staysRunning = "and keep running: project-note.";
const removed = "removed project-note";

const rows: readonly Row[] = [
  {
    after: "sync, once the picks are removed",
    selection: "picks",
    before: removePicks,
    command: syncAll,
    kept: [],
    says: removed,
  },
  {
    after: "state reset, once the picks are removed and synced",
    selection: "picks",
    before: async (context) => {
      await removePicks(context);
      await mustRun(context, syncAll);
    },
    command: ["tack", "state", "reset", "--apply"],
    kept: [],
  },
  {
    after: "a partial sync, once the source deleted a picked hook",
    selection: "picks",
    before: deleteHook,
    command: syncAll,
    exitCode: 1,
    kept: userFiles,
    says: removed,
  },
  {
    after: "sync, once the project's Codex hooks are turned off",
    selection: "picks",
    before: async (context) =>
      await mustRun(context, ["tack", "project", "hooks", "disable", "codex", ...inProject]),
    command: syncAll,
    kept: [...userFiles, "claude project"],
    says: removed,
  },
  { after: "upgrade", selection: "picks", command: ["tack", "upgrade"], kept: allFiles },
  {
    after: "source remove",
    selection: "picks",
    command: ["tack", "source", "remove", "agent-kit", "--apply"],
    kept: allFiles,
    says: "The next `tack sync --all --apply` removes them.",
  },
  {
    after: "source remove, then sync",
    selection: "picks",
    before: async (context) =>
      await mustRun(context, ["tack", "source", "remove", "agent-kit", "--apply"]),
    command: syncAll,
    kept: [],
    says: removed,
  },
  {
    after: "project remove",
    selection: "picks",
    command: removeProject,
    kept: allFiles,
    says: "They stay until project app is registered again",
  },
  {
    after: "project remove, then the project added again",
    selection: "picks",
    before: async (context) => await mustRun(context, removeProject),
    command: ["tack", "project", "add", "app", "--apply"],
    kept: userFiles,
    says: removed,
  },
  {
    after: "adapter disable",
    selection: "picks",
    command: ["tack", "adapter", "disable", "codex", "--apply"],
    kept: allFiles,
    says: "They stay until codex is enabled again and synced",
  },
  {
    after: "adapter disable, then enable",
    selection: "picks",
    before: async (context) =>
      await mustRun(context, ["tack", "adapter", "disable", "codex", "--apply"]),
    command: ["tack", "adapter", "enable", "codex", "--apply"],
    kept: allFiles,
  },
  {
    after: "extension enable",
    selection: "picks",
    command: ["tack", "extension", "enable", "docs"],
    kept: allFiles,
  },
  {
    after: "extension disable",
    selection: "picks",
    before: async (context) => await mustRun(context, ["tack", "extension", "enable", "docs"]),
    command: ["tack", "extension", "disable", "docs"],
    kept: allFiles,
  },
  {
    after: "sync of a fixed profile that dropped the hook",
    selection: "profile",
    before: async (context) => await writeHome(context, profileFile()),
    command: syncAll,
    kept: projectFiles,
  },
  {
    after: "a partial sync of a fixed profile whose hook was deleted",
    selection: "profile",
    before: deleteHook,
    command: syncAll,
    exitCode: 1,
    kept: projectFiles,
    says: "profile-inventory-unresolved",
  },
  {
    after: "profile apply again, once the profile dropped the hook",
    selection: "profile",
    before: async (context) => await writeHome(context, profileFile()),
    command: [...applyProfile, "--apply"],
    kept: [],
    says: removed,
  },
  {
    after: "project remove, which ends a profile's fixed application",
    selection: "profile",
    command: removeProject,
    kept: projectFiles,
    says: staysRunning,
  },
  {
    after: "bundle apply of a revision without the hook",
    selection: "bundle",
    command: [...applyBundle(2), "--force", "--apply"],
    kept: [],
    says: removed,
  },
  {
    after: "project remove, which ends a bundle's fixed application",
    selection: "bundle",
    command: removeProject,
    kept: projectFiles,
    says: staysRunning,
  },
];

describe.concurrent("the hooks left in the settings files", () => {
  it.each(rows)(
    "after $after",
    async ({ selection, before, command, exitCode = 0, kept, says }) => {
      const { context, close } = await hookWorld(selection);
      try {
        await before?.(context);
        const result = await context.exec({ argv: command, cwd: project });
        expect(result.exitCode, result.stdout + result.stderr).toBe(exitCode);
        if (says !== undefined) expect(flat(result)).toContain(says);
        expect(await observed(context)).toEqual(expected(kept));
      } finally {
        await close();
      }
    },
    180_000,
  );
});

/**
 * The rows that fail today: both commands remove links only, and say nothing of the hook entries.
 * The follow-up is "hook entries removed by state clean and state reset". Once it ships, each
 * `it.fails` and the test beside it, which pins what happens today, turn red: move the row to the
 * table above.
 */
const failing: readonly Pick<Row, "after" | "command" | "kept">[] = [
  {
    after: "state clean of one project",
    command: ["tack", "state", "clean", ...inProject, "--apply"],
    kept: userFiles,
  },
  {
    after: "state clean of every target",
    command: ["tack", "state", "clean", "--all", "--apply"],
    kept: [],
  },
  { after: "state reset", command: ["tack", "state", "reset", "--apply"], kept: [] },
];
describe.each(failing)("the hooks left in the settings files after $after", ({ command, kept }) => {
  let world: Awaited<ReturnType<typeof hookWorld>>;
  let result: CommandResult;
  let files: Readonly<Record<string, unknown>>;
  beforeAll(async () => {
    world = await hookWorld("picks");
    result = await world.context.exec({ argv: command, cwd: project });
    files = await observed(world.context);
  }, 180_000);
  afterAll(async () => await world.close());

  it("leaves every file as it was and lists no hook entry", () => {
    expect(result).toMatchObject({ exitCode: 0 });
    expect(flat(result)).not.toContain("Hook entries");
    expect(files).toEqual(expected(allFiles));
  });
  it.fails("follow-up, hook entries removed by state clean and state reset", () => {
    expect(files).toEqual(expected(kept));
  });
});
