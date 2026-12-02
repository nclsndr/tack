import { docsIconsOutcome } from "@tackup/extension-docs/commands";
import { docsIcons } from "@tackup/definitions";
import { outcomeBuildersOf } from "../envelope/outcomes.ts";
import { describe, expect, it } from "vitest";
import { lookUpDocsIcons } from "@tackup/extension-docs/reader/icon-lookup";
import { createPublicEnvelope } from "../envelope/public-outcome.ts";
import { views } from "#test/support/views.ts";
import { renderDedicated } from "./render.ts";
import { makeStyle } from "./style.ts";

const style = makeStyle({ color: false, homeDirectory: "/home/me", width: 100 });
const view = (word: string | undefined) =>
  renderDedicated(
    createPublicEnvelope(
      "docs icons",
      docsIconsOutcome(outcomeBuildersOf(docsIcons.payloads), lookUpDocsIcons(word)),
    ),
    style,
    views,
  ) ?? "";

describe("the docs icons view", () => {
  it("prints each match under its category, an old name beside its current one", () => {
    const text = view("home");
    expect(text).toMatch(/Lucide\s+\d+\.\d+\.\d+/);
    expect(text).toMatch(/Matches\s+1/);
    expect(text).toContain("Objects and places");
    expect(text).toContain("  house (was home)");
  });

  it("warns when nothing matches", () => {
    const outcome = docsIconsOutcome(
      outcomeBuildersOf(docsIcons.payloads),
      lookUpDocsIcons("qqqq"),
    );
    expect(outcome.classification).toBe("success");
    expect(outcome.diagnostics).toEqual([
      {
        code: "docs-icons-none",
        message:
          'No docs icon matches "qqqq". Names say what an icon draws, so search for that (flask, not research), or run `tack docs icons` without a word to list them all.',
        severity: "warning",
      },
    ]);
  });
});
