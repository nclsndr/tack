import { afterEach, describe, expect, it } from "vitest";
import { mark } from "./marks.ts";

const marks = () => performance.getEntriesByType("mark").map((entry) => entry.name);

afterEach(() => {
  performance.clearMarks();
});

describe("mark", () => {
  it("marks a step of an update in the Performance timeline", () => {
    mark("tack:delta");
    mark("tack:commit");

    expect(marks()).toEqual(["tack:delta", "tack:commit"]);
  });

  it("keeps only recent marks: past 200 it starts the timeline again", () => {
    Array.from({ length: 201 }, (_, index) => mark(`step-${index}`));
    mark("tack:commit");

    expect(marks()).toEqual(["tack:commit"]);
  });
});
