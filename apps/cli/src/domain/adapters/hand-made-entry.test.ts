import { expect, it } from "vitest";
import { Schema } from "effect";
import { linkableKinds } from "../resources/kinds.ts";
import { HandMadeEntrySchema } from "./hand-made-entry.ts";

it.each(linkableKinds)("reports a hand-made entry in a folder for the kind %s", (kind) => {
  const entry = { adapter: "claude", kind, path: "/home/ada/.claude/x", entry: "file" };
  expect(Schema.decodeUnknownSync(HandMadeEntrySchema)(entry)).toEqual(entry);
});
