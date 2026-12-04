import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import type { TrialResult } from "./campaign.ts";
import { evalPerson } from "./machine.ts";
import { runProcess } from "./process.ts";

const missing = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === "ENOENT";

/**
 * The operator's own Git name and email, read from this machine's Git configuration each time and
 * never stored. The eval person's values are left out: every trial holds them.
 */
async function operatorIdentity(): Promise<string[]> {
  const values = await Promise.all(
    ["user.name", "user.email"].map(async (key) => {
      const result = await runProcess(["git", "config", "--get", key], {
        timeoutMs: 10000,
        outputBytes: 65536,
      });
      return result.exitCode === 0 ? result.stdout.trim() : "";
    }),
  );
  const evalValues = new Set<string>([evalPerson.name, evalPerson.email]);
  return values.filter((value) => value.length > 0 && evalValues.has(value) === false);
}

/** Every regular file under a folder, without installed packages, which hold others' names. */
async function evidenceFiles(directory: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (missing(error) === true) return [];
    throw error;
  }
  return (
    await Promise.all(
      entries.map(async (entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory() === true)
          return entry.name === "node_modules" ? [] : await evidenceFiles(path);
        return entry.isFile() === true ? [path] : [];
      }),
    )
  ).flat();
}

/** Whether a file holds any of the terms, which are already lower case. */
async function holds(path: string, terms: readonly string[]): Promise<boolean> {
  let text;
  try {
    text = (await readFile(path, "utf8")).toLowerCase();
  } catch (error) {
    if (missing(error) === true) return false;
    throw error;
  }
  return terms.some((term) => text.includes(term));
}

/**
 * Check a saved campaign's trial evidence for the operator's own Git name and email, case ignored:
 * each trial's record and the files of its fixture inside the campaign. Returns a Markdown section
 * that names each trial and file holding them, and never the name or email.
 */
export async function identityCheck(
  directory: string,
  results: readonly TrialResult[],
): Promise<string> {
  const terms = (await operatorIdentity()).map((term) => term.toLowerCase());
  if (terms.length === 0)
    return "Operator identity check skipped: this machine's Git configuration names no user.\n";
  const campaign = resolve(directory);
  const findings = (
    await Promise.all(
      results.map(async (result) => {
        const fixture = result.execution?.metadata["fixtureDirectory"];
        const inside =
          typeof fixture === "string" && resolve(fixture).startsWith(`${campaign}${sep}`);
        const files = [
          join(campaign, `${result.id}.json`),
          ...(inside ? await evidenceFiles(resolve(fixture)) : []),
        ];
        const holding = (
          await Promise.all(
            files.map(async (file) => ((await holds(file, terms)) === true ? [file] : [])),
          )
        ).flat();
        return holding.length === 0
          ? []
          : [{ id: result.id, files: holding.map((file) => relative(campaign, file)).sort() }];
      }),
    )
  ).flat();
  if (findings.length === 0) return "No trial evidence holds the operator's Git name or email.\n";
  return [
    `**The operator's Git name or email is in the evidence of ${findings.length} ${findings.length === 1 ? "trial" : "trials"}.** Replace it before this directory leaves this machine:`,
    "",
    ...findings.map((finding) => `- ${finding.id}: ${finding.files.join(", ")}`),
    "",
  ].join("\n");
}
