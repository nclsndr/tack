import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { repositoryRoot } from "../support/paths.ts";

const read = (path: string) => readFileSync(join(repositoryRoot, path), "utf8");

/** The props the reader hands to one kind of source module, from the type it renders them by. */
const propsOf = (module: "Navigation" | "layouts"): ReadonlyArray<string> => {
  const props = new RegExp(`\\b${module}\\?: [^{;]*\\{([^}]*)\\}`, "u").exec(
    read("packages/docs/src/runtime.tsx"),
  );
  return [...(props?.[1] ?? "").matchAll(/(\w+)\??:/gu)].map((match) => match[1] ?? "");
};

/** The names in backticks that a text lists in its sentence starting with `opening`. */
const namesAfter = (text: string, opening: string): ReadonlyArray<string> => {
  const sentence = text.replaceAll(/\s+/gu, " ").split(opening)[1]?.split(".")[0] ?? "";
  return [...sentence.matchAll(/`(\w+)`/gu)].map((match) => match[1] ?? "");
};

describe.each([
  "apps/website/docs/docs/reference/docs.mdx",
  "packages/extension-docs/builtin/skills/use-tack-docs/references/declare-docs.md",
])("%s", (path) => {
  it.each([
    { module: "Navigation", opening: "`Navigation` receives" },
    { module: "layouts", opening: "Each layout receives" },
  ] as const)("names every prop the reader gives to $module", ({ module, opening }) => {
    const props = propsOf(module);
    expect(props).toContain("children");
    expect(namesAfter(read(path), opening)).toEqual(props);
  });
});
