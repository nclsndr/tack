import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { DocsDestinationSchema, DocsProjectSliceSchema } from "./docs-slice.ts";

const source = "21380456-fa78-4ed4-95ae-110da2a6d41c";
const decode = Schema.decodeUnknownSync(DocsProjectSliceSchema);

describe("the docs slice of a project", () => {
  it("accepts attachments with one explicit writing default", () => {
    const slice = {
      attachments: [
        { sourceRegistrationId: source, name: "guide", writingDefault: true },
        { sourceRegistrationId: source, name: "notes" },
      ],
      destination: "manual/docs",
    };
    expect(decode(slice)).toEqual(slice);
  });

  it.each([
    [
      "attaches the same docs resource twice",
      [
        { sourceRegistrationId: source, name: "guide" },
        { sourceRegistrationId: source, name: "guide" },
      ],
      "Docs attachments must be unique.",
    ],
    [
      "names two writing defaults",
      [
        { sourceRegistrationId: source, name: "guide", writingDefault: true },
        { sourceRegistrationId: source, name: "notes", writingDefault: true },
      ],
      "Docs settings can have at most one explicit writing default.",
    ],
  ])("refuses a slice that %s", (_case, attachments, message) => {
    expect(() => decode({ attachments })).toThrow(message);
  });

  it.each(["", "/abs", "a//b", "a/../b", "a\\b", "./a"])(
    "refuses the destination %j, which leaves or misnames a project folder",
    (destination) => {
      expect(() => Schema.decodeUnknownSync(DocsDestinationSchema)(destination)).toThrow(
        "Docs destination must be a relative path inside each project root.",
      );
    },
  );
});
