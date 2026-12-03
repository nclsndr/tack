import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

/* What the release command lines share: the checkout's version, and calls to git, gh and GitHub. */

const root = join(import.meta.dirname, "..");

/** The stdout of a command in the checkout. */
export const capture = (command: string, ...args: ReadonlyArray<string>): string =>
  execFileSync(command, args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    maxBuffer: 64 * 1024 * 1024,
  }).trim();

/** The lines a command prints. */
export const lines = (command: string, ...args: ReadonlyArray<string>): ReadonlyArray<string> =>
  capture(command, ...args)
    .split("\n")
    .filter((line) => line !== "");

/** The version the root manifest states. */
export const checkoutVersion = (): string => {
  const manifest: { readonly version?: string } = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  );
  if (manifest.version === undefined) throw new Error("The root manifest states no version.");
  return manifest.version;
};

/** A required environment variable, as GitHub Actions sets it. */
export const required = (name: string): string => {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`Set ${name}.`);
  return value;
};

/** Hands values to the later steps and jobs of the workflow, and prints them. */
export const setOutputs = (values: Readonly<Record<string, string>>): void => {
  const text = Object.entries(values)
    .map(([key, value]) => `${key}=${value}\n`)
    .join("");
  process.stdout.write(text);
  const file = process.env["GITHUB_OUTPUT"];
  if (file !== undefined) appendFileSync(file, text);
};

/** Fails the run with every problem as its own annotation. */
export const refuse = (problems: ReadonlyArray<string>): void => {
  if (problems.length === 0) return;
  problems.forEach((problem) => console.log(`::error::${problem}`));
  process.exit(1);
};
