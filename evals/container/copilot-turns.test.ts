import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drivers, normalize } from "../src/drivers.ts";

const script = join(import.meta.dir, "copilot-turns.mjs");
// Stands in for Copilot CLI: answers with the prompt and its session, writes a usage file in
// Copilot's format, writes none for a prompt that says so, and fails a prompt that says so.
const fakeCopilot = `const { writeFileSync } = require("node:fs");
const argv = process.argv.slice(2);
const after = (flag) => argv[argv.indexOf(flag) + 1];
const prompt = after("-p");
console.log(JSON.stringify({ type: "assistant.message", data: { content: prompt, session: after("--session-id"), model: after("--model") } }));
const usage = { inputTokens: prompt.length, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 1 };
if (prompt !== "no usage")
  writeFileSync(after("--usage-output-file"), JSON.stringify({ totalNanoAiu: prompt.length * 1e9, modelMetrics: { [after("--model")]: { usage } } }));
process.exit(prompt === "fail" ? 3 : 0);`;
const converse = async (input: string) => {
  const copilot = join(await mkdtemp(join(tmpdir(), "tack-copilot-turns-")), "copilot.cjs");
  await writeFile(copilot, fakeCopilot);
  const result = spawnSync("node", [script, "node", copilot, "--model", "mai-code-2"], {
    input,
    encoding: "utf8",
  });
  const lines = result.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  return { status: result.status, stderr: result.stderr, stdout: result.stdout, lines };
};
const lines = (messages: string[]) =>
  messages.map((message) => `${JSON.stringify(message)}\n`).join("");

test("sends each message as one user turn of the same session and reports its usage", async () => {
  const { status, stderr, lines: events } = await converse(`${lines(["Hello\nthere"])}\n`);

  expect(stderr).toBe("");
  expect(status).toBe(0);
  const [answer, turn, ...rest] = events;
  expect(answer.data).toMatchObject({ content: "Hello\nthere", model: "mai-code-2" });
  expect(answer.data.session).toMatch(/^[0-9a-f-]{36}$/);
  expect(turn).toMatchObject({ type: "tack.turn", exitCode: 0, usage: { totalNanoAiu: 11e9 } });
  // The blank line sent no message.
  expect(rest).toEqual([]);
});

test("reports a failed user turn and exits with its code, and a missing usage file as null", async () => {
  const { status, lines: events } = await converse(lines(["no usage", "fail"]));

  expect(events[1]).toEqual({ type: "tack.turn", exitCode: 0, usage: null });
  expect(events[3]).toMatchObject({ type: "tack.turn", exitCode: 3 });
  expect(status).toBe(3);
});

test("speaks the protocol the Copilot driver answers and reads", async () => {
  const invocation = drivers.copilot.invocation({
    profile: { driver: "copilot", model: "mai-code-2", effort: "low" },
    limits: { wallSeconds: 60, toolCalls: 5, outputBytes: 1024 },
    system: "Frame",
    messages: ["Hi", "Yes"],
  });
  // The runner sends the first message, then answers each output line, as the wrapper prints them.
  const first = await converse(invocation.stdin);
  const replies = first.stdout
    .trim()
    .split("\n")
    .map((line) => invocation.respond?.(line));
  const followUp = replies.find((reply) => typeof reply === "string") ?? "";
  const { stdout, lines: events } = await converse(invocation.stdin + followUp);

  expect(followUp).toBe(`${JSON.stringify("Yes")}\n`);
  expect(events.find((event) => event.type === "assistant.message").data.session).toBe(
    events.findLast((event) => event.type === "assistant.message").data.session,
  );
  expect(normalize("copilot", stdout, 2)).toMatchObject({
    finalAnswer: "Yes",
    completed: true,
    userTurns: 2,
    observedModel: "mai-code-2",
    usage: { input: 3, output: 1, aiCredits: 3, complete: true },
  });
});
