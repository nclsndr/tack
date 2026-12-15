import { keys } from "effect/Record";

import type { AdapterId, AdapterDescriptor, AdapterDestinations } from "./adapter-schema.ts";

/**
 * The static adapter registry used by planning, reconciliation and import discovery, keyed by
 * adapter ID in canonical code-unit order. Its keys are the closed set of adapter IDs.
 *
 * `sameName` holds only what each harness's own documentation states, cited beside it; a kind
 * without a documented rule is left out, and the `resource-shadowed` warning says so.
 */
const adapterTable = {
  // Claude Code reads agents, its subagents, as Markdown files in `agents`. It leaves a skill
  // with `disable-model-invocation: true` out of the model's list. It reads hooks from the `hooks`
  // key of its settings files: in a project, the personal `settings.local.json`, never the
  // `settings.json` a team commits.
  claude: {
    hidesModelDisabledSkills: true,
    projectSkillDirectory: [".claude", "skills"],
    userSkillDirectory: [".claude", "skills"],
    projectAgentDirectory: [".claude", "agents"],
    userAgentDirectory: [".claude", "agents"],
    // Skills, personal over project: https://code.claude.com/docs/en/skills
    // Subagents, project (priority 3) over user (4): https://code.claude.com/docs/en/sub-agents
    sameName: { skill: "user", agent: "project" },
    projectHookSettings: [".claude", "settings.local.json"],
    userHookSettings: [".claude", "settings.json"],
  },
  cline: {
    projectSkillDirectory: [".cline", "skills"],
    userSkillDirectory: [".cline", "skills"],
    // "the global skill takes precedence": https://docs.cline.bot/customization/skills
    sameName: { skill: "user" },
  },
  codex: {
    projectSkillDirectory: [".agents", "skills"],
    userSkillDirectory: [".agents", "skills"],
    // "Codex doesn't merge them; both can appear": https://learn.chatgpt.com/docs/build-skills
    sameName: { skill: "both" },
    // Codex reads hooks in Claude Code's three levels from `~/.codex/hooks.json`, and in a trusted
    // project only from `.codex/hooks.json`, a file a team may commit, so Tack writes a project's
    // hooks there only once the operator turns that shared hook file on for the project. It runs a
    // new or changed hook once the operator trusts it in `/hooks`. Its command handlers take
    // `type`, `command`, `timeout`, `statusMessage` and `async`; it skips `prompt` and `agent`
    // handlers, and does not document its `mcp_tool` fields as Claude Code's:
    // https://learn.chatgpt.com/docs/hooks
    userHookSettings: [".codex", "hooks.json"],
    sharedProjectHookSettings: [".codex", "hooks.json"],
    hookHandlers: { command: ["type", "command", "timeout", "statusMessage", "async"] },
    hookEvents: [
      "SessionStart",
      "SessionEnd",
      "PreToolUse",
      "PermissionRequest",
      "PostToolUse",
      "PreModelRequest",
      "PostModelRequest",
      "PreCompact",
      "PostCompact",
      "UserPromptSubmit",
      "SubagentStart",
      "SubagentStop",
      "Stop",
      "Interrupt",
    ],
    hookLimit: "runs a new or changed hook only once you trust it in /hooks",
  },
  copilot: {
    projectSkillDirectory: [".github", "skills"],
    userSkillDirectory: [".copilot", "skills"],
    // "Project-level skills take precedence over personal skills":
    // https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-config-dir-reference
    sameName: { skill: "project" },
  },
  // Cursor includes a skill with `disable-model-invocation: true` only when it is invoked by name.
  cursor: {
    hidesModelDisabledSkills: true,
    projectSkillDirectory: [".cursor", "skills"],
    userSkillDirectory: [".cursor", "skills"],
  },
  gemini: {
    projectSkillDirectory: [".gemini", "skills"],
    userSkillDirectory: [".gemini", "skills"],
    // Workspace over user: https://geminicli.com/docs/cli/skills/
    sameName: { skill: "project" },
  },
  // OpenCode hides a skill with `disable-model-invocation: true` from the model's list.
  opencode: {
    hidesModelDisabledSkills: true,
    projectSkillDirectory: [".opencode", "skills"],
    userSkillDirectory: [".config", "opencode", "skills"],
    // The later source wins, and the project's comes after the global one:
    // https://opencode.ai/docs/skills/
    sameName: { skill: "project" },
  },
  // Pi includes a skill with `disable-model-invocation: true` only when it is invoked by name. Its
  // skills docs keep the first skill found and do not say which folder comes first.
  pi: {
    hidesModelDisabledSkills: true,
    projectSkillDirectory: [".pi", "skills"],
    userSkillDirectory: [".pi", "agent", "skills"],
  },
} as const satisfies Readonly<Record<string, AdapterDestinations>>;

/** The adapter IDs in table order, which is canonical code-unit order. */
export const adapterIds = keys(adapterTable);

/** Returns the statically advertised descriptor for one adapter ID. */
export const adapterDescriptor = (adapter: AdapterId): AdapterDescriptor => ({
  id: adapter,
  ...adapterTable[adapter],
});

/** Every adapter descriptor in table order. */
export const adapterDescriptors = adapterIds.map(adapterDescriptor);

/** The adapters with a shared hook file, whose project hooks an operator turns on per project. */
export const sharedHookAdapters: ReadonlyArray<AdapterId> = adapterDescriptors
  .filter((descriptor) => descriptor.sharedProjectHookSettings !== undefined)
  .map((descriptor) => descriptor.id);
