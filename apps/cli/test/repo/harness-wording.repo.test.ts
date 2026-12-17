import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";
import { extensionBuiltIns, repositoryRoot } from "#test/support/paths.ts";

/**
 * Phrases that call the program Tack links into an agent. The glossary names that program an agent
 * harness and keeps "agent" for the AI in a session, so help, views and messages must not bring
 * these back. The two retired `tack init` codes are here too.
 */
const retired = [
  /coding[- ]agents?/i,
  /\bagent (?:folders?|homes?|director(?:y|ies)|adapters?)\b/i,
  /\benable this agent\b/i,
  /\bagents that receive\b/i,
  /\benabled agents?\b(?! harness)/i,
  /\bagents? found in\b/i,
  /\bagent-home-not-found\b/,
  /\bagent-found-not-enabled\b/,
];

/** The CLI's own source, without tests and the built-in or generated skill text. */
const sourceFiles = (directory: string): ReadonlyArray<string> =>
  readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory())
      return name === "builtins" || name === "generated" ? [] : sourceFiles(path);
    return name.endsWith(".ts") && name.includes(".test") === false ? [path] : [];
  });

/** The built-in skills and guides of the core and the extensions, as agents read them. */
const builtInMarkdown = (directory: string): ReadonlyArray<string> =>
  readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return builtInMarkdown(path);
    return name.endsWith(".md") ? [path] : [];
  });

/** The lines of `files` that use a retired phrase, as `path:line: text`. */
const retiredLines = (files: ReadonlyArray<string>) =>
  files.flatMap((path) =>
    readFileSync(path, "utf8")
      .split("\n")
      .flatMap((line, index) =>
        retired.some((pattern) => pattern.test(line))
          ? [`${relative(repositoryRoot, path)}:${index + 1}: ${line.trim()}`]
          : [],
      ),
  );

it("never calls the program Tack links into an agent in the CLI's help, views or messages", () => {
  expect(retiredLines(sourceFiles(join(repositoryRoot, "apps/cli/src")))).toEqual([]);
});

it("never calls the program Tack links into an agent in the built-in or generated skills", () => {
  const skills = [join(repositoryRoot, "apps/cli/src/builtins"), ...extensionBuiltIns].flatMap(
    builtInMarkdown,
  );
  const generated = join(repositoryRoot, "apps/cli/src/domain/generated/guidance-skill.ts");
  expect(retiredLines([...skills, generated])).toEqual([]);
});
