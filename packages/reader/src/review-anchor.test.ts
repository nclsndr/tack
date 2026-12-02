import { describe, expect, it } from "vitest";
import { anchorOf, type DraftedPlace } from "./review-anchor.ts";
import { analyzeDocument } from "./source.ts";

const path = "/Users/ada/plans/docs/plan.mdx";

const blocksOf = (...lines: readonly string[]) =>
  analyzeDocument(path, lines.join("\n"), { requireTitle: false }).blocks;

/** The place of the block at `line`, as the browser drafts it. */
const at = (blocks: ReturnType<typeof blocksOf>, line: number) => {
  const block = blocks.find(({ source }) => source.startLine === line);
  if (block === undefined) throw new Error(`No block at line ${line}.`);
  return { id: block.id, version: block.version };
};

/** A comment on words of the block at `line`. */
const onText = (
  blocks: ReturnType<typeof blocksOf>,
  line: number,
  exact: string,
  prefix = "",
  suffix = "",
): DraftedPlace => ({
  target: "text",
  block: at(blocks, line),
  quote: { exact, prefix, suffix },
});

const found = (blocks: ReturnType<typeof blocksOf>, drafted: DraftedPlace) => {
  const { status, block } = anchorOf(blocks, drafted);
  return [status, block?.source.startLine];
};

describe("anchorOf an edited block", () => {
  it.each([
    ["spaces", "The agent will ", " for real"],
    ["only what comes before", "The agent will ", ""],
    ["only what comes after", "", " for real"],
  ])("tells equal words apart by their context: %s", (_, prefix, suffix) => {
    const before = blocksOf(
      "# Plan",
      "",
      "The lead may ship today at noon.",
      "",
      "The agent will ship today for real.",
    );
    const after = blocksOf(
      "# Plan",
      "",
      "The lead may ship today at noon.",
      "",
      "The agent will ship today for real now.",
    );
    expect(found(after, onText(before, 5, "ship today", prefix, suffix))).toEqual(["edited", 5]);
  });

  it("does not take the same word somewhere unrelated for the commented one", () => {
    const before = blocksOf(
      "# Plan",
      "",
      "We store each batch twice.",
      "",
      "Nightly batch jobs are out of scope.",
    );
    const after = blocksOf("# Plan", "", "Nightly batch jobs are out of scope.");
    expect(found(after, onText(before, 3, "batch", "We store each ", " twice."))).toEqual([
      "stale",
      undefined,
    ]);
  });

  it("takes a short quote elsewhere only with enough of its context", () => {
    const before = blocksOf("# Plan", "", "We store each batch twice.", "", "End.");
    const drafted = onText(before, 3, "batch", "We store each ", " twice.");
    expect(found(blocksOf("# Plan", "", "New.", "", "Beach batch jobs."), drafted)).toEqual([
      "stale",
      undefined,
    ]);
    expect(
      found(blocksOf("# Plan", "", "New.", "", "Then store each batch once."), drafted),
    ).toEqual(["edited", 5]);
  });

  it("takes a short quote on the same line with a little of its context", () => {
    const before = blocksOf("# Plan", "", "We store each batch twice.");
    const drafted = onText(before, 3, "batch", "We store each ", " twice.");
    expect(found(blocksOf("# Plan", "", "The branch batch runs."), drafted)).toEqual(["edited", 3]);
  });

  it("finds a long quote wherever it went, whatever is around it now", () => {
    const before = blocksOf("# Plan", "", "So nothing ever leaves this machine today.", "", "End.");
    const after = blocksOf(
      "# Plan",
      "",
      "New.",
      "",
      "In short: nothing ever leaves this machine, ever.",
    );
    expect(
      found(after, onText(before, 3, "nothing ever leaves this machine", "So ", " today.")),
    ).toEqual(["edited", 5]);
  });

  it("finds the only words of a page, which have no context", () => {
    expect(
      found(blocksOf("Ship it!"), {
        target: "text",
        block: { id: `${path}:1:1`, version: "x" },
        quote: { exact: "Ship it", prefix: "", suffix: "" },
      }),
    ).toEqual(["edited", 1]);
  });

  it("prefers the nearest of places with the same context", () => {
    const same = "We ship it soon.";
    const before = blocksOf("# Plan", "", same, "", "a", "", "b", "", same);
    const after = blocksOf("# Plan", "", `${same} A`, "", "a", "", "b", "", `${same} B`);
    expect(found(after, onText(before, 9, "ship it", "We ", " soon."))).toEqual(["edited", 9]);
    expect(found(after, onText(before, 3, "ship it", "We ", " soon."))).toEqual(["edited", 3]);
  });

  it.each([
    ["a hard break", "Line one\\\nline two.", "one line"],
    ["inline marks", "We **`wait`, not poll** here.", "wait, not poll"],
    ["a term", 'A <Term title="a folder">source</Term> is read.', "A source is read"],
    ["a footnote mark", "It stays[^1] here.", "stays here"],
    ["a link", "See [the docs](https://tackup.dev/docs) first.", "the docs first"],
    [
      "words a figure draws",
      '<System id="flow" title="A review reaches the agent" nodes={[]} />',
      "review reaches",
    ],
  ])("finds words across %s", (_, line, exact) => {
    const before = blocksOf("# Plan", "", line);
    const after = blocksOf(
      "# Plan",
      "",
      line.replace(/\.$/, " now.").replace("nodes={[]}", "nodes={[1]}"),
    );
    expect(found(after, onText(before, 3, exact))).toEqual(["edited", 3]);
  });

  it("finds words that run over two blocks in the first of them", () => {
    const before = blocksOf("# Plan", "", "First ends here.", "", "Second starts.");
    const after = blocksOf("# Plan", "", "First now ends here.", "", "Second starts.");
    expect(found(after, onText(before, 3, "ends here.\n\nSecond", "First ", " starts."))).toEqual([
      "edited",
      3,
    ]);
  });

  it.each([" ", "—"])("finds nothing for words without letters: %j", (exact) => {
    const before = blocksOf("# Plan", "", "Yes — no.");
    expect(found(blocksOf("# Plan", "", "Yes — no!"), onText(before, 3, exact))).toEqual([
      "stale",
      undefined,
    ]);
  });

  it("finds one letter in a very long block", () => {
    const before = blocksOf("# Plan", "", "e".repeat(50_000));
    expect(
      found(blocksOf("# Plan", "", `${"e".repeat(50_000)}f`), onText(before, 3, "e", "", "eeeeee")),
    ).toEqual(["edited", 3]);
  });
});

describe("anchorOf a moved block", () => {
  const before = blocksOf(
    "# Plan",
    "",
    "## A",
    "",
    "Not decided yet.",
    "",
    "## B",
    "",
    "Not decided yet.",
  );
  const after = blocksOf(
    "# Plan",
    "",
    "Intro.",
    "",
    "## A",
    "",
    "Not decided yet.",
    "",
    "## B",
    "",
    "Not decided yet.",
  );

  it("takes the equal block whose context matches", () => {
    expect(found(after, onText(before, 9, "Not decided", "B\n", " yet."))).toEqual(["moved", 11]);
    expect(found(after, onText(before, 5, "Not decided", "A\n", " yet."))).toEqual(["moved", 7]);
  });

  it("takes the nearest equal block without a quote, and the later of two as near", () => {
    expect(found(after, { target: "block", block: at(before, 9) })).toEqual(["moved", 11]);
    expect(found(after, { target: "block", block: at(before, 5) })).toEqual(["moved", 7]);
  });

  it("takes any equal block for an id that names no lines", () => {
    expect(
      found(after, { target: "block", block: { id: "x", version: at(before, 5).version } }),
    ).toEqual(["moved", 7]);
  });
});

describe("anchorOf a figure or a block", () => {
  it.each(['id="flow"', "id='flow'", 'id={"flow"}'])(
    "finds an edited figure by its id, written %s",
    (id) => {
      const before = blocksOf("# Plan", "", `<System ${id} nodes={[]} />`);
      const after = blocksOf("# Plan", "", "Intro.", "", `<System ${id} nodes={[1]} />`);
      expect(
        found(after, { target: "figure", block: at(before, 3), figure: { id: "flow" } }),
      ).toEqual(["edited", 5]);
      expect(found(after, { target: "figure", block: at(before, 3), figure: {} })).toEqual([
        "stale",
        undefined,
      ]);
      expect(
        found(after, { target: "figure", block: at(before, 3), figure: { id: "other" } }),
      ).toEqual(["stale", undefined]);
    },
  );

  it("finds a block with a fixed typo on its lines, and not another block put there", () => {
    const before = blocksOf("# Plan", "", "Nothing leves the machine.", "", "End.");
    const drafted: DraftedPlace = {
      target: "block",
      block: at(before, 3),
      quote: { exact: "Nothing leves the machine.", prefix: "", suffix: "" },
    };
    expect(
      found(blocksOf("# Plan", "", "Nothing leaves the machine.", "", "End."), drafted),
    ).toEqual(["edited", 3]);
    expect(found(blocksOf("# Plan", "", "End."), drafted)).toEqual(["stale", undefined]);
    expect(
      found(blocksOf("# Plan", "", "Now.", "", "End."), {
        ...drafted,
        quote: { exact: "—", prefix: "", suffix: "" },
      }),
    ).toEqual(["stale", undefined]);
  });
});
