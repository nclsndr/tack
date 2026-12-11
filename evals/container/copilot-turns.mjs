import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";

// Copilot CLI's prompt mode answers one message and exits. This keeps one conversation across the
// user's messages: each input line is one JSON-encoded message, and each user turn is one
// prompt-mode Copilot process of the same session. After each user turn, one `tack.turn` line
// reports that process's exit code and the usage file it wrote, so the runner sends the next
// message or closes the input. It exits with the last user turn's code, once the input closes.
const [executable, ...args] = process.argv.slice(2);
const session = randomUUID();
const run = (argv) =>
  new Promise((resolve, reject) => {
    const child = spawn(executable, argv, { stdio: ["ignore", "inherit", "inherit"] });
    child.once("error", reject);
    child.once("close", (code) => resolve(code ?? 1));
  });
const usage = (file) => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};
let exitCode = 0;
let turn = 0;
for await (const line of createInterface({ input: process.stdin })) {
  if (line.trim() === "") continue;
  turn += 1;
  const file = `/tmp/copilot-usage-${session}-${turn}.json`;
  const message = JSON.parse(line);
  exitCode = await run([
    ...args,
    "--session-id",
    session,
    "--usage-output-file",
    file,
    "-p",
    message,
  ]);
  process.stdout.write(`${JSON.stringify({ type: "tack.turn", exitCode, usage: usage(file) })}\n`);
}
process.exit(exitCode);
