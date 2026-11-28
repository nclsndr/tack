import { expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import {
  bundleDigest,
  bundleFactsDigest,
  decodeBundle,
  encodeBundle,
  makeBundleManifest,
} from "./bundle-codec.ts";
import type { BundleContent } from "./bundle-schema.ts";
import { encodeTar, type ArchiveEntry } from "./tar.ts";
import { nodeGzip } from "../../platform/compression/compression.ts";
import { refusalOf } from "./bundle-refusal.test-support.ts";
const text = new TextEncoder();
const entries: ArchiveEntry[] = [
  {
    path: "sources/source-0/tack.yaml",
    kind: "file",
    mode: 0o644,
    bytes: text.encode("version: 1\nprofiles: [{name: ci, path: ci.yaml}]\n"),
  },
  {
    path: "sources/source-0/ci.yaml",
    kind: "file",
    mode: 0o644,
    bytes: text.encode("version: 1\nname: ci\nmembers: []\n"),
  },
];
const content: BundleContent = {
  version: 1,
  profile: { sourceKey: "source-0", name: "ci", path: "ci.yaml" },
  sources: [{ key: "source-0", bindings: {}, resources: [], prerequisites: [] }],
  files: entries.map((entry) => ({
    path: entry.path,
    kind: entry.kind,
    mode: entry.mode,
    size: entry.bytes.length,
    sha256: bundleDigest(entry.bytes),
  })),
};
const raw = (manifest: unknown, files = entries) =>
  gzipSync(
    encodeTar([
      {
        path: "manifest.json",
        kind: "file",
        mode: 0o644,
        bytes: text.encode(JSON.stringify(manifest)),
      },
      ...files,
    ]),
  );
it("validates a readable independently versioned manifest and deterministic byte inventory", () => {
  const manifest = makeBundleManifest(content);
  expect(decodeBundle(nodeGzip, encodeBundle(nodeGzip, manifest, entries)).manifest).toEqual(
    manifest,
  );
  expect(
    makeBundleManifest({
      ...content,
      profile: { path: "ci.yaml", name: "ci", sourceKey: "source-0" },
    }).identity,
  ).toBe(manifest.identity);
});
const listedEntries = (bad: BundleContent) => {
  const listed = new Set(bad.files.map((file) => file.path));
  return entries.filter((entry) => listed.has(entry.path));
};
const factsOf = (files: ReadonlyArray<ArchiveEntry>) =>
  files.map((entry) => ({
    path: entry.path,
    kind: entry.kind,
    mode: entry.mode,
    size: entry.bytes.length,
    sha256: bundleDigest(entry.bytes),
  }));
const nested = [
  ...entries,
  {
    path: "sources/source-0/folder/file",
    kind: "file" as const,
    mode: 0o644,
    bytes: text.encode("content"),
  },
];
const extra = {
  path: "elsewhere",
  kind: "file" as const,
  mode: 0o644,
  bytes: text.encode("not a projection"),
};
it("refuses an unsupported bundle version before reading its facts", () => {
  expect(
    refusalOf(() => decodeBundle(nodeGzip, raw({ ...makeBundleManifest(content), version: 99 }))),
  ).toEqual({
    code: "profile-bundle-version",
    message:
      "Unsupported bundle version. Use a release that supports this bundle or export bundle version 1.",
  });
});
it.each([
  [
    "a manifest that is not JSON",
    () =>
      gzipSync(
        encodeTar([
          { path: "manifest.json", kind: "file", mode: 0o644, bytes: text.encode("{") },
          ...entries,
        ]),
      ),
  ],
  [
    "unknown manifest authority",
    () => raw({ ...makeBundleManifest(content), senderOwnership: [] }),
  ],
])("refuses %s as an invalid manifest", (_case, bytes) => {
  expect(refusalOf(() => decodeBundle(nodeGzip, bytes()))).toEqual({
    code: "profile-bundle-invalid",
    message: expect.stringMatching(/^Invalid bundle manifest: /),
  });
});
it.each([
  ["no manifest", () => gzipSync(encodeTar(entries)), "Missing regular manifest.json."],
  [
    "an altered identity",
    () => raw({ ...makeBundleManifest(content), identity: "0".repeat(64) }),
    "Bundle identity does not match its manifest facts.",
  ],
  [
    "a mismatched digest",
    () =>
      raw(
        makeBundleManifest({
          ...content,
          files: content.files.map((file) => ({ ...file, sha256: "0".repeat(64) })),
        }),
      ),
    "Payload facts/digest mismatch: sources/source-0/tack.yaml",
  ],
  [
    "duplicate source keys",
    () =>
      raw(makeBundleManifest({ ...content, sources: [...content.sources, ...content.sources] })),
    "Duplicate/conflicting source keys or missing defining source.",
  ],
  [
    "a missing defining source",
    () => raw(makeBundleManifest({ ...content, sources: [] })),
    "Duplicate/conflicting source keys or missing defining source.",
  ],
  [
    "a listed file the archive lacks",
    () => raw(makeBundleManifest(content), entries.slice(1)),
    "Payload facts/digest mismatch: sources/source-0/tack.yaml",
  ],
  [
    "unlisted payload content",
    () =>
      raw(makeBundleManifest(content), [
        ...entries,
        { path: "sources/source-0/extra", kind: "file", mode: 0o644, bytes: text.encode("extra") },
      ]),
    "Archive contains unlisted payload content.",
  ],
  [
    "a binding to an undeclared source",
    () =>
      raw(
        makeBundleManifest({
          ...content,
          sources: [
            { key: "source-0", bindings: { team: "absent" }, resources: [], prerequisites: [] },
          ],
        }),
      ),
    "Unknown source key in bindings for source-0.",
  ],
  [
    "a projection parent without directory facts",
    () => raw(makeBundleManifest({ ...content, files: factsOf(nested) }), nested),
    "Missing explicit directory facts for sources/source-0/folder/file.",
  ],
  [
    "a payload outside every source projection",
    () =>
      raw(makeBundleManifest({ ...content, files: factsOf([...entries, extra]) }), [
        ...entries,
        extra,
      ]),
    "Payload is outside a declared source projection: elsewhere",
  ],
])("refuses %s before any projection can be used", (_case, bytes, message) => {
  expect(refusalOf(() => decodeBundle(nodeGzip, bytes()))).toEqual({
    code: "profile-bundle-invalid",
    message,
  });
});
it.each([
  [
    "a duplicate file fact",
    { ...content, files: [...content.files, ...content.files.slice(0, 1)] },
    "Duplicate manifest file: sources/source-0/tack.yaml",
  ],
  [
    "a source without its declaration",
    {
      ...content,
      files: content.files.filter((file) => file.path.endsWith("tack.yaml") === false),
    },
    "Missing projected declaration for source-0.",
  ],
  [
    "a missing defining profile file",
    { ...content, profile: { ...content.profile, path: "missing.yaml" } },
    "The defining profile file is missing.",
  ],
  [
    "a resource without content",
    {
      ...content,
      sources: [
        {
          key: "source-0",
          bindings: {},
          prerequisites: [],
          resources: [{ kind: "command" as const, name: "ghost", path: "ghost.md", direct: true }],
        },
      ],
    },
    "Missing command:ghost content in source source-0.",
  ],
  [
    "a duplicate resource identity",
    {
      ...content,
      sources: [
        {
          key: "source-0",
          bindings: {},
          prerequisites: [],
          resources: [
            { kind: "command" as const, name: "same", path: "ci.yaml", direct: true },
            { kind: "command" as const, name: "same", path: "ci.yaml", direct: true },
          ],
        },
      ],
    },
    "Duplicate resource identity in source source-0: command:same",
  ],
])("refuses an inventory with %s", (_case, bad: BundleContent, message) => {
  expect(
    refusalOf(() => decodeBundle(nodeGzip, raw(makeBundleManifest(bad), listedEntries(bad)))),
  ).toEqual({ code: "profile-bundle-invalid", message });
});
it("refuses manifest content that is not a bundle", () => {
  expect(() =>
    makeBundleManifest({ ...content, profile: { ...content.profile, name: "Not A Name" } }),
  ).toThrow();
});

it("rejects a received Git credential store even when its manifest identity and digests match", () => {
  const sensitive: ArchiveEntry = {
    path: "sources/source-0/.git-credentials",
    kind: "file",
    mode: 0o600,
    bytes: text.encode("https://fixture-user:fixture-secret@example.invalid"),
  };
  const files = [...entries, sensitive];
  const manifest = makeBundleManifest({
    ...content,
    files: files.map((entry) => ({
      path: entry.path,
      kind: entry.kind,
      mode: entry.mode,
      size: entry.bytes.length,
      sha256: bundleDigest(entry.bytes),
    })),
  });
  expect(refusalOf(() => decodeBundle(nodeGzip, raw(manifest, files)))).toEqual({
    code: "profile-bundle-sensitive",
    message:
      "Refused sensitive operator/configuration path: sources/source-0/.git-credentials. Remove it from resource/support content before export.",
  });
});

it("digests bundle facts independently of property order", () => {
  expect(bundleFactsDigest({ b: [{ y: 1, x: 2 }], a: "first" })).toBe(
    bundleFactsDigest({ a: "first", b: [{ x: 2, y: 1 }] }),
  );
  expect(bundleFactsDigest({ a: 1 })).not.toBe(bundleFactsDigest({ a: 2 }));
});

it("refuses to export content whose compressed archive exceeds the bundle limit", () => {
  const blobs = [1, 2].map((index): ArchiveEntry => ({
    path: `sources/source-0/blob-${index}.bin`,
    kind: "file",
    mode: 0o644,
    bytes: new Uint8Array(randomBytes(4_500_000)),
  }));
  const all = [...entries, ...blobs];
  const manifest = makeBundleManifest({
    ...content,
    files: all.map((entry) => ({
      path: entry.path,
      kind: entry.kind,
      mode: entry.mode,
      size: entry.bytes.length,
      sha256: bundleDigest(entry.bytes),
    })),
  });

  expect(refusalOf(() => encodeBundle(nodeGzip, manifest, all))).toEqual({
    code: "profile-bundle-limit",
    message: "Compressed artifact exceeds the bundle limit. Narrow content before export.",
  });
});
