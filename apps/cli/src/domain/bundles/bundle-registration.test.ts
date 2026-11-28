import { expect, it } from "vitest";
import { Schema, Result } from "effect";
import { SourceLabelSchema } from "../sources/source-schema.ts";
import { bundleRegistrations, bundleSourceLabel } from "./bundle-registration.ts";
import { buildBundleManifest } from "./bundle-codec.ts";
import { refusalOf } from "./bundle-refusal.test-support.ts";
const manifest = Result.getOrThrow(
  buildBundleManifest({
    version: 1,
    profile: { sourceKey: "source-0", name: "ci", path: "ci.yaml" },
    sources: [
      { key: "source-0", bindings: { team: "source-1" }, resources: [], prerequisites: [] },
      { key: "source-1", bindings: {}, resources: [], prerequisites: [] },
    ],
    files: [],
  }),
);
it("gives every artifact/key a usable bounded portable local qualifier", () => {
  const source = {
    identity: manifest.identity,
    sourceKey: "a".repeat(64),
    bindings: {},
    sourceKeys: {},
    files: [],
  };
  expect(Schema.is(SourceLabelSchema)(bundleSourceLabel(source))).toBe(true);
  expect(bundleSourceLabel(source)).not.toBe(
    bundleSourceLabel({ ...source, sourceKey: "different" }),
  );
  expect(bundleSourceLabel(source)).not.toBe(
    bundleSourceLabel({ ...source, identity: "0".repeat(64) }),
  );
});
it.each([
  [
    "a source has no recipient identity",
    new Map<string, string>(),
    "Missing recipient identity for source-0.",
  ],
  [
    "a binding names a source without one",
    new Map([["source-0", "one"]]),
    "Unknown source binding team → source-1.",
  ],
])("refuses to construct registrations when %s", (_case, ids, message) => {
  expect(refusalOf(bundleRegistrations(manifest, ids, (key) => `/payload/${key}`))).toEqual({
    code: "profile-bundle-identity",
    message,
  });
});
it("binds every source to its fresh recipient identity", () => {
  const registrations = Result.getOrThrow(
    bundleRegistrations(
      manifest,
      new Map([
        ["source-0", "one"],
        ["source-1", "two"],
      ]),
      (key) => `/payload/${key}`,
    ),
  );
  expect(registrations[0]?.bundle?.bindings).toEqual({ team: "two" });
});
