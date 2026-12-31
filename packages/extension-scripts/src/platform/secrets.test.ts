import { describe, expect, it } from "vitest";
import { secretScrubber } from "./secrets.ts";

describe("secret values in a text", () => {
  it.each([
    ["every value, ignoring empty ones", "a s3cret, k3y, s3cret", ["s3cret", "k3y", ""]],
    ["the longer of two values that start alike", "a abcdef, abc, abcdef", ["abc", "abcdef"]],
    [
      "a value with quotes, line breaks and pattern characters",
      'a p"\n.*$&, k, k',
      ['p"\n.*$&', "k"],
    ],
  ])("replaces %s", (_, text, values) => {
    expect(secretScrubber(values).text(text)).toBe("a <redacted>, <redacted>, <redacted>");
  });

  it("leaves a text alone when there is no value to look for", () => {
    expect(secretScrubber([""]).text("a s3cret")).toBe("a s3cret");
  });
});

describe("secret values in a stream", () => {
  it.each([
    ["-abcdef-", "-<redacted>-"],
    ["-abcabcx-", "-<redacted><redacted>x-"],
    ['abcde-q"\nq', "<redacted>de-<redacted>"],
    ["ababcab", "ab<redacted>ab"],
    ['xq"\n-bcx', 'xq"\n-<redacted>'],
  ])("scrubs %j as in the whole text, wherever it is cut into chunks", (text, expected) => {
    const scrubber = secretScrubber(["abc", "abcdef", "bcx", 'q"\nq']);
    expect(scrubber.text(text)).toBe(expected);
    for (let first = 0; first <= text.length; first += 1)
      for (let second = first; second <= text.length; second += 1) {
        const stream = scrubber.stream();
        const parts = [text.slice(0, first), text.slice(first, second), text.slice(second)];
        expect(parts.map((part) => stream.push(part)).join("") + stream.end()).toBe(expected);
      }
  });

  it("holds back only an ending that may start a value, and releases it once it does not", () => {
    const stream = secretScrubber(["s3cret"]).stream();
    expect(stream.push("done\n")).toBe("done\n");
    expect(stream.push("a s3c")).toBe("a ");
    expect(stream.push("ond s3cre")).toBe("s3cond ");
    expect(stream.push("t s")).toBe("<redacted> ");
    expect(stream.end()).toBe("s");
    expect(stream.end()).toBe("");
  });
});
