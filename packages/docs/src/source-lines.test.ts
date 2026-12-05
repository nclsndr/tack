import { afterEach, describe, expect, it, vi } from "vitest";
import { physicalSlice } from "./source-lines.ts";

const reference = (startLine: number, endLine: number) => ({
  path: "/docs/a.md",
  startLine,
  endLine,
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("physicalSlice", () => {
  it("joins the referenced lines with \\n, whatever the text's line endings", () => {
    const text = "one\r\ntwo\nthree\r\nfour";
    expect(physicalSlice(text, reference(1, 1))).toBe("one");
    expect(physicalSlice(text, reference(2, 3))).toBe("two\nthree");
    expect(physicalSlice(text, reference(3, 9))).toBe("three\nfour");
    expect(physicalSlice("", reference(1, 1))).toBe("");
  });

  it("slices another text after the first, not the first text's lines", () => {
    expect(physicalSlice("a\nb", reference(2, 2))).toBe("b");
    expect(physicalSlice("c\nd", reference(2, 2))).toBe("d");
    expect(physicalSlice("a\nb", reference(1, 1))).toBe("a");
  });

  it("splits a text once for every block sliced from it in turn", () => {
    const text = Array.from({ length: 200 }, (_, index) => `line ${index}`).join("\n");
    physicalSlice("warm up another text", reference(1, 1));
    const split = vi.spyOn(String.prototype, "split");
    const slices = Array.from({ length: 100 }, (_, index) =>
      physicalSlice(text, reference(index + 1, index + 2)),
    );

    expect(slices[99]).toBe("line 99\nline 100");
    expect(split).toHaveBeenCalledTimes(1);
  });
});
