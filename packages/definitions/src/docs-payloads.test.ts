import { DocsProjectSchema } from "./docs-payloads.ts";
import { expect, it } from "@effect/vitest";
import { Schema } from "effect";

const source = "21380456-fa78-4ed4-95ae-110da2a6d41c";
const otherSource = "7d3f1c2a-9b4e-4f6a-8c1d-2e5b6a7c8d9e";
const guide = { sourceRegistrationId: source, name: "guide" };
const notes = { sourceRegistrationId: source, name: "notes" };

it("accepts a project whose default writing resource is one of its attachments", () => {
  const project = {
    projectName: "demo",
    attachments: [guide, notes],
    defaultWritingResource: notes,
  };

  expect(Schema.decodeUnknownSync(DocsProjectSchema)(project)).toEqual(project);
});

it("refuses a project that attaches the same docs resource twice", () => {
  expect(() =>
    Schema.decodeUnknownSync(DocsProjectSchema)({
      projectName: "demo",
      attachments: [guide, guide],
    }),
  ).toThrow("Docs attachments must be unique.");
});

it("refuses a default writing resource that is not attached", () => {
  expect(() =>
    Schema.decodeUnknownSync(DocsProjectSchema)({
      projectName: "demo",
      attachments: [guide],
      defaultWritingResource: { ...guide, sourceRegistrationId: otherSource },
    }),
  ).toThrow("The default writing resource must be attached.");
});
