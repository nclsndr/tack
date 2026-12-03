import { appendFileSync } from "node:fs";

/* What a command that GitHub Actions runs reads and reports. */

/** A required environment variable. */
export const required = (name: string): string => {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`Set ${name}.`);
  return value;
};

/** Hands values to the later steps and jobs of the workflow, and prints them. */
export const setOutputs = (values: Readonly<Record<string, string>>): void => {
  const lines = Object.entries(values)
    .map(([key, value]) => `${key}=${value}\n`)
    .join("");
  process.stdout.write(lines);
  const file = process.env["GITHUB_OUTPUT"];
  if (file !== undefined) appendFileSync(file, lines);
};

/** Ends the command with every problem as its own annotation; returns when there is none. */
export const refuse = (problems: ReadonlyArray<string>): void => {
  if (problems.length === 0) return;
  problems.forEach((problem) => console.log(`::error::${problem}`));
  process.exit(1);
};
