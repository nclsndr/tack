import { describe, expect, it } from "vitest";
import { releaseNotes } from "./notes.ts";

describe("releaseNotes", () => {
  it("groups titles under Breaking, Features and Fixes and leaves the rest out", () => {
    expect(
      releaseNotes([
        "feat(cli)!: remove a flag (#3)",
        "feat(docs): review a page (#2)",
        "fix: keep links (#1)",
        "docs: say more",
        "chore(release): v0.1.1",
        "not conventional",
      ]),
    ).toBe(
      [
        "## Breaking",
        "",
        "- **cli**: remove a flag (#3)",
        "",
        "## Features",
        "",
        "- **docs**: review a page (#2)",
        "",
        "## Fixes",
        "",
        "- keep links (#1)",
        "",
      ].join("\n"),
    );
  });

  it("says so when no commit changes what users see", () => {
    expect(releaseNotes(["ci: run less", "docs: say more"])).toBe("No user-facing changes.\n");
  });
});
