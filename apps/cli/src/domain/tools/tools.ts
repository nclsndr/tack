import { Schema } from "effect";
import { sortedUnique } from "../identity/ordering.ts";
import type { ResourceKind } from "../resources/kinds.ts";

/**
 * The tools: what agents use, beside the resources they read. Today docs, to read and search, and
 * scripts, to run. A tool is off until the operator switches it on; only then do help, guides,
 * built-in skills and doctor show it. Its resources, commands and links work either way, so a
 * source that declares a switched-off tool stays healthy.
 */
export const toolIds = ["docs", "scripts"] as const;

/** One tool. */
export type ToolId = (typeof toolIds)[number];

/** One tool, as state records it and a flag names it. */
export const ToolIdSchema = Schema.Literals(toolIds);

/** What one tool brings: the resource kinds it uses and the built-in skills that teach it. */
type ToolManifest = {
  readonly kinds: ReadonlyArray<ResourceKind>;
  readonly builtInSkills: ReadonlyArray<string>;
};

/** One row per tool, like the resource kinds and the adapter table. */
const toolTable = {
  docs: { kinds: ["docs"], builtInSkills: ["write-reader-figures"] },
  scripts: { kinds: ["script"], builtInSkills: [] },
} as const satisfies Record<ToolId, ToolManifest>;

/** The persisted switched-on tools, each once, in canonical order. */
export const EnabledToolsSchema = Schema.Array(ToolIdSchema).check(
  sortedUnique((tool) => tool, {
    duplicate: "Enabled tools must be unique.",
    unordered: "Enabled tools must use canonical code-unit ordering.",
  }),
);

/** The tools a state switches on; a state that records none switches none on. */
export const enabledToolsOf = (data: {
  readonly enabledTools?: ReadonlyArray<ToolId>;
}): ReadonlyArray<ToolId> => data.enabledTools ?? [];

/** The switched-on tools once `tools` are switched on beside `enabled`, in canonical order. */
export const switchOn = (
  enabled: ReadonlyArray<ToolId>,
  tools: ReadonlyArray<ToolId>,
): ReadonlyArray<ToolId> =>
  toolIds.filter((tool) => enabled.includes(tool) || tools.includes(tool));

/** The built-in skills that teach the tools `enabled` leaves off, which Tack then does not deliver. */
export const switchedOffBuiltInSkills = (enabled: ReadonlyArray<ToolId>): ReadonlyArray<string> =>
  toolIds.flatMap((tool) => (enabled.includes(tool) ? [] : toolTable[tool].builtInSkills));

/** A line's trailing marker naming the tool it teaches, such as `<!-- tool: docs -->`. */
const toolLine = /^(.*?)\s*<!-- tool: ([a-z]+) -->$/;

/**
 * Text for the tools switched on: a line that ends with a tool's marker stays, without it, only
 * while that tool is on. Guidance marks the lines that teach a tool this way.
 */
export const withToolLines = (text: string, enabled: ReadonlyArray<ToolId>): string =>
  text
    .split("\n")
    .flatMap((line) => {
      const marked = toolLine.exec(line);
      if (marked === null) return [line];
      return enabled.some((tool) => tool === marked[2]) ? [marked[1] ?? ""] : [];
    })
    .join("\n");

/** The tools that resources of `kinds` belong to and `enabled` leaves off, in canonical order. */
export const offToolsUsedBy = (
  kinds: ReadonlyArray<ResourceKind>,
  enabled: ReadonlyArray<ToolId>,
): ReadonlyArray<ToolId> =>
  toolIds.filter(
    (tool) =>
      enabled.includes(tool) === false &&
      toolTable[tool].kinds.some((kind: ResourceKind) => kinds.includes(kind)),
  );

/** The tool that uses a resource kind, or `undefined` for a kind every Tack shows. */
export const toolOfKind = (kind: ResourceKind): ToolId | undefined =>
  toolIds.find((tool) => toolTable[tool].kinds.some((toolKind) => toolKind === kind));
