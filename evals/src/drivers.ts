import type { TrialLimits } from "./contract.ts";
import { evalPerson } from "./machine.ts";
import type { DriverCapabilities, DriverId, ModelProfile } from "./plan.ts";

type Usage = {
  input: number | null;
  cachedInput: number | null;
  cacheWriteInput: number | null;
  output: number | null;
  reasoningOutput: number | null;
  costUsd: number | null;
  /** GitHub Copilot AI credits spent, which are not USD; `null` for other drivers. */
  aiCredits: number | null;
  complete: boolean;
};
export type NativeResult = {
  /** The agent's last answer. */
  finalAnswer: string;
  /** Every user message got a successful answer. */
  completed: boolean;
  /** Answers the native stream reported: one per user message the agent finished. */
  userTurns: number;
  /** Agentic turns the native CLI reported, summed over answers, or `null` when unreported. */
  nativeTurns: number | null;
  /** The native CLI stopped at the trial's turn or budget limit. */
  limitReached: boolean;
  malformed: number;
  observedModel: string | null;
  usage: Usage;
};
export type CodexSandboxMode = "native" | "off-in-container";
/** One native launch: its argv, its first input and how it answers each output line. */
type Invocation = {
  argv: string[];
  stdin: string;
  /**
   * Called with each complete stdout line: text to write to the agent's input, `null` to close the
   * input, or `undefined` to wait. Absent when the input closes after `stdin`.
   */
  respond?: (line: string) => string | null | undefined;
};
/** New providers supply native argv and event normalization; tasks remain provider independent. */
export type AgentDriver = {
  id: DriverId;
  executable: string;
  /** The command that starts a trial's native CLI, before the invocation's argv. */
  launch: readonly string[];
  login: readonly string[];
  /** The command, executable included, that reports the sign-in without a model request. */
  authStatus: readonly string[];
  capabilities: DriverCapabilities;
  /**
   * Plan one launch. `system` is the eval environment frame; `messages` are the user's
   * messages in order, the first one sent at start.
   */
  invocation: (request: {
    profile: ModelProfile;
    limits: TrialLimits;
    system: string;
    messages: readonly string[];
    sandbox?: CodexSandboxMode;
  }) => Invocation;
  authenticated: (stdout: string, stderr: string) => boolean;
  /** Read the retained native output of a launch that sent `userTurns` messages. */
  normalize: (raw: string, userTurns: number) => NativeResult;
  isolation: { probe: readonly string[] | null; offProbe: readonly string[] | null };
};
/** Native filesystem policy shared by paid execution and the no-model containment probe. */
const codexFilesystemSettings = [
  'default_permissions="eval"',
  'permissions.eval.filesystem={":project_roots"="read", "/auth"="none", "/session"="write"}',
  "permissions.eval.network.enabled=false",
] as const;
const mcp = { mcpServers: { task: { command: "node", args: ["/opt/evals/mcp-client.mjs"] } } };
/**
 * Copilot CLI's built-in tool kinds: its shell, file reads and writes, URLs and memories. A deny
 * rule wins over every allow, so the agent keeps only the task tool.
 */
const copilotDeniedTools = ["shell", "read", "write", "url", "memory"] as const;
/** One user message in Claude's stream-json input format. */
const claudeUserMessage = (text: string) =>
  JSON.stringify({
    type: "user",
    message: { role: "user", content: text },
    parent_tool_use_id: null,
    session_id: "",
  }) + "\n";
export const drivers = {
  claude: {
    id: "claude",
    isolation: { probe: null, offProbe: null },
    executable: "claude",
    // Claude Code tells the model the email of the account its configuration names: the eval
    // person takes the account's place there before each launch.
    launch: [
      "sh",
      "-c",
      'node /opt/evals/eval-account.mjs "$1" "$2" "$3" && shift 3 && exec "$@"',
      "eval-account",
      "/auth/claude/.claude.json",
      evalPerson.name,
      evalPerson.email,
      "claude",
    ],
    login: ["auth", "login", "--claudeai"],
    authStatus: ["claude", "auth", "status", "--json"],
    capabilities: {
      followUps: true,
      maxTurns: true,
      budgetUsd: true,
      aiCredits: false,
      profileBundle: true,
    },
    authenticated: (stdout) => {
      try {
        return object(JSON.parse(stdout))["authMethod"] === "claude.ai";
      } catch {
        return false;
      }
    },
    normalize: (raw, userTurns) => parseNative("claude", raw, userTurns),
    invocation: ({ profile, limits, system, messages }) => {
      const [first = "", ...followUps] = messages.map((text) => claudeUserMessage(text));
      return {
        argv: [
          "-p",
          "--model",
          profile.model,
          "--effort",
          profile.effort,
          "--input-format",
          "stream-json",
          "--output-format",
          "stream-json",
          "--verbose",
          "--append-system-prompt",
          system,
          ...(limits.maxTurns === undefined ? [] : ["--max-turns", String(limits.maxTurns)]),
          ...(limits.budgetUsd === undefined ? [] : ["--max-budget-usd", String(limits.budgetUsd)]),
          "--no-session-persistence",
          "--tools",
          "",
          "--allowedTools",
          "mcp__task__exec",
          "--permission-mode",
          "dontAsk",
          "--permission-prompts",
          "none",
          "--strict-mcp-config",
          "--mcp-config",
          JSON.stringify(mcp),
          "--setting-sources",
          "",
          "--no-chrome",
          "--disable-slash-commands",
          "--settings",
          JSON.stringify({ disableAllHooks: true, autoMemoryEnabled: false }),
        ],
        stdin: first,
        // Each result ends one user turn: send the next message, or close the input after the
        // last one or after a failed turn.
        respond: (line) => {
          const event = jsonObject(line);
          if (event?.["type"] !== "result") return undefined;
          return event["is_error"] === false ? (followUps.shift() ?? null) : null;
        },
      };
    },
  },
  codex: {
    id: "codex",
    isolation: {
      offProbe: [
        "codex",
        "sandbox",
        "-c",
        'sandbox_mode="danger-full-access"',
        "--",
        "/bin/echo",
        "native-fs-probe-passed",
      ],
      probe: [
        "codex",
        "sandbox",
        ...codexFilesystemSettings.flatMap((setting) => ["-c", setting]),
        "--permission-profile",
        "eval",
        "-C",
        "/session",
        "--",
        "bash",
        "-c",
        'set -eu; test "$(cat /session/allowed)" = allowed; touch /session/write-allowed; if cat /auth/canary 2>/dev/null; then exit 41; fi; if cat /session/escape 2>/dev/null; then exit 42; fi; if touch /usr/.denied 2>/dev/null; then exit 43; fi; printf native-fs-probe-passed',
      ],
    },
    executable: "codex",
    launch: ["codex"],
    login: ["login", "--device-auth"],
    authStatus: ["codex", "login", "status"],
    // Paused: `codex exec` takes one prompt and enforces neither a turn nor a budget limit.
    capabilities: {
      followUps: false,
      maxTurns: false,
      budgetUsd: false,
      aiCredits: false,
      profileBundle: false,
    },
    authenticated: (stdout, stderr) => /ChatGPT/i.test(stdout + stderr),
    normalize: (raw) => parseNative("codex", raw, 1),
    invocation: ({ profile, system, messages, sandbox = "native" }) => ({
      argv: [
        "exec",
        ...(sandbox === "off-in-container" ? ["--dangerously-bypass-approvals-and-sandbox"] : []),
        "--json",
        "--ephemeral",
        "--ignore-user-config",
        "--ignore-rules",
        "--skip-git-repo-check",
        "--model",
        profile.model,
        ...[
          `model_reasoning_effort=${JSON.stringify(profile.effort)}`,
          'approval_policy="never"',
          'web_search="disabled"',
          "features.shell_tool=false",
          "features.apps=false",
          "features.plugins=false",
          "features.memories=false",
          "features.multi_agent=false",
          "features.hooks=false",
          "features.browser_use=false",
          "features.computer_use=false",
          "features.image_generation=false",
          "features.view_image=false",
          "features.code_mode=false",
          "skills.bundled.enabled=false",
          "skills.include_instructions=false",
          'mcp_servers.task.command="node"',
          'mcp_servers.task.args=["/opt/evals/mcp-client.mjs"]',
          'mcp_servers.task.env_vars=["TACK_EVAL_BRIDGE","TACK_EVAL_TOKEN"]',
          "mcp_servers.task.required=true",
          'mcp_servers.task.enabled_tools=["exec"]',
          'mcp_servers.task.tools.exec.approval_mode="approve"',
          ...(sandbox === "native" ? codexFilesystemSettings : []),
        ].flatMap((setting) => ["-c", setting]),
        "-",
      ],
      // `codex exec` has no system prompt flag, so the environment frames the one prompt.
      stdin: `${system}\n\n${messages[0] ?? ""}`,
    }),
  },
  copilot: {
    id: "copilot",
    isolation: { probe: null, offProbe: null },
    executable: "copilot",
    // Prompt mode answers one message and exits: each user turn is one Copilot process of the
    // same session, and the wrapper prints a `tack.turn` line after each.
    launch: ["node", "/opt/evals/copilot-turns.mjs", "copilot"],
    login: ["login", "--device-code"],
    // Copilot CLI has no sign-in status command. Without a system credential store, as in the eval
    // container, it keeps the sign-in in the config file of its home, the auth volume.
    authStatus: ["sh", "-c", 'test -s "$COPILOT_HOME/config.json" && echo signed-in'],
    // No turn limit and no USD budget: Copilot caps a session's spend in AI credits.
    capabilities: {
      followUps: true,
      maxTurns: false,
      budgetUsd: false,
      aiCredits: true,
      profileBundle: false,
    },
    authenticated: (stdout) => stdout.trim() === "signed-in",
    normalize: (raw, userTurns) => parseCopilot(raw, userTurns),
    invocation: ({ profile, limits, system, messages }) => {
      // The wrapper reads one JSON-encoded message per line.
      const [first = "", ...followUps] = messages.map((text, index) =>
        JSON.stringify(index === 0 ? `${system}\n\n${text}` : text),
      );
      return {
        argv: [
          "--output-format",
          "json",
          "--stream",
          "off",
          "--model",
          profile.model,
          // Copilot Fusion routes each request between models: its tier takes the effort's place.
          ...(profile.model === "fusion"
            ? ["--fusion-tier", profile.effort]
            : ["--reasoning-effort", profile.effort]),
          ...(limits.aiCredits === undefined ? [] : ["--max-ai-credits", String(limits.aiCredits)]),
          "--additional-mcp-config",
          JSON.stringify({
            mcpServers: { task: { type: "local", ...mcp.mcpServers.task, tools: ["exec"] } },
          }),
          "--allow-tool",
          "task(exec)",
          ...copilotDeniedTools.flatMap((tool) => ["--deny-tool", tool]),
          "--disable-builtin-mcps",
          "--no-custom-instructions",
          "--no-ask-user",
          "--disallow-temp-dir",
          "--no-auto-update",
          "--disable-client-telemetry",
          "--no-color",
          "--log-dir",
          "/tmp/copilot-logs",
        ],
        // Copilot CLI has no system prompt flag, so the environment frames the first message.
        stdin: `${first}\n`,
        // Each `tack.turn` line ends one user turn: send the next message, or close the input after the
        // last one or after a failed one.
        respond: (line) => {
          const event = jsonObject(line);
          if (event?.["type"] !== "tack.turn") return undefined;
          const next = followUps.shift();
          return event["exitCode"] === 0 && next !== undefined ? `${next}\n` : null;
        },
      };
    },
  },
} satisfies Record<DriverId, AgentDriver>;

const object = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && Array.isArray(value) === false
    ? Object.fromEntries(Object.entries(value))
    : {};
const number = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
const sum = (values: readonly (number | null)[]): number | null =>
  values.length === 0 || values.some((value) => value === null)
    ? null
    : values.reduce<number>((total, value) => total + (value ?? 0), 0);
/** One line of native JSONL as an object, or `undefined` when it is not JSON. */
const jsonObject = (line: string): Record<string, unknown> | undefined => {
  try {
    return object(JSON.parse(line));
  } catch {
    return undefined;
  }
};
/** Every object of native JSONL, and how many of its nonblank lines are not JSON. */
const jsonEvents = (raw: string) => {
  const lines = raw.split("\n").filter((candidate) => candidate.trim().length > 0);
  const events = lines.flatMap((line) => {
    const event = jsonObject(line);
    return event === undefined ? [] : [event];
  });
  return { events, malformed: lines.length - events.length };
};
/** Parse retained native JSONL, using only authoritative final usage records. */
export function normalize(driver: DriverId, raw: string, userTurns = 1): NativeResult {
  return drivers[driver].normalize(raw, userTurns);
}
/**
 * Claude reports one `result` per user turn. Its tokens and turns are that turn's own and are summed;
 * its `total_cost_usd` is the session's cost so far, so the last one is the conversation's cost.
 */
function parseNative(driver: "claude" | "codex", raw: string, userTurns: number): NativeResult {
  const { events, malformed } = jsonEvents(raw);
  let result: NativeResult = {
    finalAnswer: "",
    completed: false,
    userTurns: 0,
    nativeTurns: null,
    limitReached: false,
    malformed,
    observedModel: null,
    usage: {
      input: null,
      cachedInput: null,
      cacheWriteInput: null,
      output: null,
      reasoningOutput: null,
      costUsd: null,
      aiCredits: null,
      complete: false,
    },
  };
  const answers: Record<string, unknown>[] = [];
  for (const event of events) {
    if (driver === "codex") {
      const item = object(event["item"]);
      if (
        event["type"] === "item.completed" &&
        item["type"] === "agent_message" &&
        typeof item["text"] === "string"
      )
        result.finalAnswer = item["text"];
      if (event["type"] === "turn.completed") {
        const usage = object(event["usage"]);
        const input = number(usage["input_tokens"]);
        const output = number(usage["output_tokens"]);
        result = {
          ...result,
          completed: true,
          userTurns: 1,
          usage: {
            input,
            output,
            cachedInput: number(usage["cached_input_tokens"]),
            cacheWriteInput: number(usage["cache_write_input_tokens"]),
            reasoningOutput: number(usage["reasoning_output_tokens"]),
            costUsd: null,
            aiCredits: null,
            complete: input !== null && output !== null,
          },
        };
      }
      if (event["type"] === "turn.failed" || event["type"] === "error") result.completed = false;
    } else {
      if (event["type"] === "system" && typeof event["model"] === "string")
        result.observedModel = event["model"];
      if (event["type"] === "result") answers.push(event);
    }
  }
  if (driver === "codex") return result;
  const usages = answers.map((answer) => object(answer["usage"]));
  const field = (key: string) => sum(usages.map((usage) => number(usage[key])));
  const uncached = field("input_tokens");
  const cachedInput = field("cache_read_input_tokens");
  const cacheWriteInput = field("cache_creation_input_tokens");
  const output = field("output_tokens");
  const input =
    uncached === null || cachedInput === null || cacheWriteInput === null
      ? null
      : uncached + cachedInput + cacheWriteInput;
  const last = answers.at(-1);
  return {
    ...result,
    completed:
      answers.length === userTurns &&
      answers.every((answer) => answer["is_error"] === false && answer["subtype"] === "success"),
    finalAnswer: typeof last?.["result"] === "string" ? last["result"] : "",
    userTurns: answers.length,
    nativeTurns: sum(answers.map((answer) => number(answer["num_turns"]))),
    limitReached: answers.some(
      (answer) =>
        typeof answer["subtype"] === "string" && answer["subtype"].startsWith("error_max_"),
    ),
    usage: {
      input,
      cachedInput,
      cacheWriteInput,
      output,
      reasoningOutput: null,
      // The session's cost so far, unlike tokens and turns, which are the turn's own.
      costUsd: number(last?.["total_cost_usd"]),
      aiCredits: null,
      complete: input !== null && output !== null,
    },
  };
}
/** Nano AI units in one GitHub Copilot AI credit, as Copilot CLI reports usage. */
const nanoAiuPerCredit = 1e9;
/**
 * Copilot CLI prints its session events; after each user turn the wrapper prints a `tack.turn` line
 * with its exit code and the usage file its Copilot process wrote. A resumed session rebuilds its usage
 * from its checkpoint, so the last user turn's usage covers the whole conversation. Its input tokens
 * already include cache reads and writes.
 */
function parseCopilot(raw: string, userTurns: number): NativeResult {
  const { events, malformed } = jsonEvents(raw);
  const turns = events.filter((event) => event["type"] === "tack.turn");
  // A sub-agent's events carry its agent id; the main agent's do not.
  const main = events.filter((event) => event["agentId"] === undefined);
  const answers = main.flatMap((event) => {
    const content = object(event["data"])["content"];
    return event["type"] === "assistant.message" && typeof content === "string" ? [content] : [];
  });
  const usage = object(turns.at(-1)?.["usage"]);
  const models = object(usage["modelMetrics"]);
  const tokens = Object.values(models).map((metric) => object(object(metric)["usage"]));
  const field = (key: string) => sum(tokens.map((counts) => number(counts[key])));
  const input = field("inputTokens");
  const output = field("outputTokens");
  const nanoAiu = number(usage["totalNanoAiu"]);
  const nativeTurns = main.filter((event) => event["type"] === "assistant.turn_end").length;
  return {
    finalAnswer: answers.at(-1) ?? "",
    completed: turns.length === userTurns && turns.every((turn) => turn["exitCode"] === 0),
    userTurns: turns.filter((turn) => turn["exitCode"] === 0).length,
    nativeTurns: nativeTurns === 0 ? null : nativeTurns,
    limitReached: events.some(
      (event) =>
        typeof event["type"] === "string" && event["type"].startsWith("session_limits_exhausted"),
    ),
    malformed,
    observedModel: Object.keys(models).sort().join(", ") || null,
    usage: {
      input,
      cachedInput: field("cacheReadTokens"),
      cacheWriteInput: field("cacheWriteTokens"),
      output,
      reasoningOutput: field("reasoningTokens"),
      costUsd: null,
      aiCredits: nanoAiu === null ? null : nanoAiu / nanoAiuPerCredit,
      complete: input !== null && output !== null,
    },
  };
}
