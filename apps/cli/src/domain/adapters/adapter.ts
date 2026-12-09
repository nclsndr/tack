import { keys } from "effect/Record";

import type { AdapterId, AdapterDescriptor, AdapterDestinations } from "./adapter-schema.ts";

/**
 * The static adapter registry used by planning, reconciliation and import discovery, keyed by
 * adapter ID in canonical code-unit order. Its keys are the closed set of adapter IDs.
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
  },
  // Cline calls commands workflows. Its extension and CLI both read these two workflow folders.
  cline: {
    commandLimit: "runs a command as /NAME.md, extension included",
    projectCommandDirectory: [".clinerules", "workflows"],
    userCommandDirectory: ["Documents", "Cline", "Workflows"],
    projectSkillDirectory: [".cline", "skills"],
    userSkillDirectory: [".cline", "skills"],
  },
  codex: {
    projectSkillDirectory: [".agents", "skills"],
    userSkillDirectory: [".agents", "skills"],
  },
  // Copilot CLI reads Markdown commands only from Claude Code's `.claude/commands`, so it gets none.
  copilot: {
    projectSkillDirectory: [".github", "skills"],
    userSkillDirectory: [".copilot", "skills"],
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
  },
  // OpenCode hides a skill with `disable-model-invocation: true` from the model's list.
  opencode: {
    hidesModelDisabledSkills: true,
    projectCommandDirectory: [".opencode", "commands"],
    userCommandDirectory: [".config", "opencode", "commands"],
    projectSkillDirectory: [".opencode", "skills"],
    userSkillDirectory: [".config", "opencode", "skills"],
  },
  // Pi calls commands prompt templates and loads only direct `.md` children of `prompts`. A skill
  // with `disable-model-invocation: true` is available only through its command.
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
