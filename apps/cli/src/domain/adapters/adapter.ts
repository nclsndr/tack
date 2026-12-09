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
  // with `disable-model-invocation: true` out of the model's list.
  claude: {
    hidesModelDisabledSkills: true,
    projectSkillDirectory: [".claude", "skills"],
    userSkillDirectory: [".claude", "skills"],
    projectAgentDirectory: [".claude", "agents"],
    userAgentDirectory: [".claude", "agents"],
    // Skills, personal over project: https://code.claude.com/docs/en/skills
    // Subagents, project (priority 3) over user (4): https://code.claude.com/docs/en/sub-agents
    sameName: { skill: "user", agent: "project" },
  },
  // Cline calls commands workflows. Its extension and CLI both read these two workflow folders.
  cline: {
    commandLimit: "runs a command as /NAME.md, extension included",
    projectCommandDirectory: [".clinerules", "workflows"],
    userCommandDirectory: ["Documents", "Cline", "Workflows"],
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
  },
  // Copilot CLI reads Markdown commands only from Claude Code's `.claude/commands`, so it gets none.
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
    projectCommandDirectory: [".cursor", "commands"],
    userCommandDirectory: [".cursor", "commands"],
    projectSkillDirectory: [".cursor", "skills"],
    userSkillDirectory: [".cursor", "skills"],
  },
  // Gemini CLI reads commands only as TOML files, and Tack links Markdown untranslated.
  gemini: {
    projectSkillDirectory: [".gemini", "skills"],
    userSkillDirectory: [".gemini", "skills"],
    // Workspace over user: https://geminicli.com/docs/cli/skills/
    sameName: { skill: "project" },
  },
  // OpenCode hides a skill with `disable-model-invocation: true` from the model's list.
  opencode: {
    hidesModelDisabledSkills: true,
    projectCommandDirectory: [".opencode", "commands"],
    userCommandDirectory: [".config", "opencode", "commands"],
    projectSkillDirectory: [".opencode", "skills"],
    userSkillDirectory: [".config", "opencode", "skills"],
    // The later source wins, and the project's comes after the global one:
    // https://opencode.ai/docs/skills/ and https://opencode.ai/docs/commands/
    sameName: { skill: "project", command: "project" },
  },
  // Pi calls commands prompt templates and loads only direct `.md` children of `prompts`. A skill
  // with `disable-model-invocation: true` is available only through its command. Its skills docs
  // keep the first skill found and do not say which folder comes first.
  pi: {
    hidesModelDisabledSkills: true,
    projectCommandDirectory: [".pi", "prompts"],
    userCommandDirectory: [".pi", "agent", "prompts"],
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
