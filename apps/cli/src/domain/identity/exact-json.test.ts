import { describe, expect, it } from "@effect/vitest";
import { parseExactJson, rawNumbersIn } from "./exact-json.ts";
import { isPlainObject } from "./portable.ts";

describe("JSON read and written with its exact numbers", () => {
  // JavaScript rounds each of these: to another integer, to 17 digits, to infinity or to zero.
  it.each([
    "9007199254740993",
    "-9007199254740993",
    "12345678901234567890",
    "9007199254740993.0",
    "0.1234567890123456789",
    "1.00000000000000000001",
    "9007199254740993e0",
    "1.2345678901234567890E+5",
    "123456789012345678901234567890e-10",
    "1e400",
    "-1e400",
    "1e-400",
    "-0",
    "-0.0e5",
  ])("keeps the number %s as it is written", (number) => {
    const text = `{"list":[${number}],"nested":{"value":${number}}}`;
    expect(JSON.stringify(parseExactJson(text))).toBe(text);
    expect(rawNumbersIn(parseExactJson(text))).toEqual([
      { path: ".list[0]", text: number },
      { path: ".nested.value", text: number },
    ]);
    expect(JSON.stringify(parseExactJson(number))).toBe(number);
    expect(isPlainObject(parseExactJson(number))).toBe(false);
  });

  it.each([
    ["0", 0],
    ["0.0", 0],
    ["0e7", 0],
    ["30", 30],
    ["-1.5", -1.5],
    ["1.50", 1.5],
    ["100", 100],
    ["1e2", 100],
    ["1E+2", 100],
    ["25e-1", 2.5],
    ["0.1", 0.1],
    ["0.30000000000000004", 0.30000000000000004],
    ["9007199254740992", 9007199254740992],
    ["1e21", 1e21],
    ["1.5e-7", 1.5e-7],
    ["1.7976931348623157e308", Number.MAX_VALUE],
    ["5e-324", Number.MIN_VALUE],
  ])("reads the number %s, which JavaScript holds, as a plain number", (text, value) => {
    expect(parseExactJson(text)).toBe(value);
    expect(rawNumbersIn(parseExactJson(`[${text}]`))).toEqual([]);
  });

  it("quotes a key that a key path could not tell from two", () => {
    expect(rawNumbersIn(parseExactJson('{"a.b":{"":[1e400]}}'))).toEqual([
      { path: '["a.b"][""][0]', text: "1e400" },
    ]);
  });

  it("reads every other value as JSON.parse does", () => {
    const text = '{"a":"9007199254740993","b":[true,null,{}],"c":{"rawJSON":"1"},"a b":[]}';
    expect(parseExactJson(text)).toEqual(JSON.parse(text));
    expect(rawNumbersIn(parseExactJson(text))).toEqual([]);
    expect(() => parseExactJson("{ broken")).toThrow(SyntaxError);
  });
});
