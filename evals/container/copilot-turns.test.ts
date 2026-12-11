import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(import.meta.dir, "copilot-turns.mjs");
// Stands in for Copilot CLI: answers with the prompt and its session, writes the usage file, and
// fails a prompt that says so.
const fakeCopilot = `const { writeFileSync } = require("node:fs");
const argv = process.argv.slice(2);
const after = (flag) => argv[argv.indexOf(flag) + 1];
const prompt = after("-p");
console.log(JSON.stringify({ type: "assistant.message", data: { content: prompt, session: after("--session-id"), model: after("--model") } }));
writeFileSync(after("--usage-output-file"), JSON.stringify({ totalNanoAiu: prompt.length }));
process.exit(prompt === "fail" ? 3 : 0);`;
const converse = async (messages: string[]) => {
  const copilot = join(await mkdtemp(join(tmpdir(), "tack-copilot-turns-")), "copilot.cjs");
  await writeFile(copilot, fakeCopilot);
  const result = spawnSync("node", [script, "node", copilot, "--model", "mai-code-2"], {
    input: messages.map((message) => `${JSON.stringify(message)}\n`).join(""),
    encoding: "utf8",
  });
  const lines = result.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  return { status: result.status, stderr: result.stderr, lines };
};

test("sends each message as one run of the same session and reports each run's usage", async () => {
  const { status, stderr, lines } = await converse(["Hello\nthere", "Yes"]);

  expect(stderr).toBe("");
  expect(status).toBe(0);
  const [first, firstRun, second, secondRun] = lines;
  expect(first.data).toMatchObject({ content: "Hello\nthere", model: "mai-code-2" });
  expect(second.data).toMatchObject({ content: "Yes", session: first.data.session });
  expect(first.data.session).toMatch(/^[0-9a-f-]{36}$/);
  expect(firstRun).toEqual({ type: "tack.turn", exitCode: 0, usage: { totalNanoAiu: 11 } });
  expect(secondRun).toEqual({ type: "tack.turn", exitCode: 0, usage: { totalNanoAiu: 3 } });
});

test("reports a failed run and exits with its code", async () => {
  const { status, lines } = await converse(["fail"]);

  expect(lines.at(-1)).toEqual({ type: "tack.turn", exitCode: 3, usage: { totalNanoAiu: 4 } });
  expect(status).toBe(3);
});
