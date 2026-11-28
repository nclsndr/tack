import { expect, it } from "vitest";
import {
  declarationWarnings,
  guidanceBodyLimit,
  sourceDescriptionLimit,
} from "./source-guidance.ts";
import type { SourceDeclaration } from "./source-schema.ts";

type Change = Pick<SourceDeclaration, "description" | "guidance">;

const entry = (body: string) => ({ when: "Before any edit.", body });

it.each<[string, Change, ReadonlyArray<string>]>([
  ["no description and no guidance", {}, []],
  ["a description at the limit", { description: "d".repeat(sourceDescriptionLimit) }, []],
  [
    "bodies at the limit together",
    { guidance: [entry("b".repeat(1024)), entry("b".repeat(1024))] },
    [],
  ],
  [
    "a description over the limit",
    { description: "d".repeat(sourceDescriptionLimit + 1) },
    ["source-description-long"],
  ],
  // Two entries under the limit each, over it together: the cap is per source.
  [
    "bodies over the limit together",
    { guidance: [entry("b".repeat(1024)), entry("b".repeat(1025))] },
    ["source-guidance-long"],
  ],
  // Four bytes each: the limit counts the UTF-8 bytes an agent reads, not the characters.
  [
    "a body over the limit in bytes",
    { guidance: [entry("🙂".repeat(513))] },
    ["source-guidance-long"],
  ],
])("warns about %s", (_case, change, codes) => {
  expect(declarationWarnings(change).map(({ code }) => code)).toEqual(codes);
});

it("names the limit, each entry's size and what Tack does past it", () => {
  const [description, guidance] = declarationWarnings({
    description: "d".repeat(201),
    guidance: [entry("b".repeat(2000)), entry("b".repeat(49))],
  });
  expect(description?.message).toBe(
    "The description has 201 characters; keep it to one sentence of at most 200 characters, which names what the source holds.",
  );
  expect(guidance).toEqual({
    code: "source-guidance-long",
    field: "guidance",
    message: `The guidance bodies have 2049 bytes in all (guidance[0]: 2000, guidance[1]: 49), over the ${guidanceBodyLimit} that the tack-sources skill inlines. The skill keeps each when line and points agents to this tack.yaml for the bodies: shorten them to inline them.`,
  });
});
