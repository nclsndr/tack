import { Result } from "effect";
import { expect, it } from "vitest";
import { gzipSync } from "node:zlib";
import { unpackTarGzip, packTar, type ArchiveEntry } from "./tar.ts";
import { nodeGzip } from "../../platform/compression/compression.ts";
import { refusalOf } from "./bundle-refusal.test-support.ts";

const entry = (path: string, kind: "file" | "directory" = "file"): ArchiveEntry => ({
  path,
  kind,
  mode: kind === "file" ? 0o644 : 0o755,
  bytes: new TextEncoder().encode(kind === "file" ? "hello" : ""),
});
const checksum = (header: Uint8Array) => {
  header.fill(32, 148, 156);
  const value = [...header]
    .reduce((sum, byte) => sum + byte, 0)
    .toString(8)
    .padStart(6, "0");
  header.set(new TextEncoder().encode(value + "\0 "), 148);
};
const mutate = (field: (header: Uint8Array) => void) => {
  const tar = Result.getOrThrow(packTar([entry("safe")]));
  field(tar.subarray(0, 512));
  checksum(tar.subarray(0, 512));
  return gzipSync(tar);
};
it("round trips bounded ustar files, directories, executable modes and prefix paths", () => {
  const entries = [
    entry("sources", "directory"),
    { ...entry("sources/tool.sh"), mode: 0o755 },
    entry("a/".repeat(60) + "file.txt"),
  ];
  expect(
    Result.getOrThrow(unpackTarGzip(nodeGzip, gzipSync(Result.getOrThrow(packTar(entries))))),
  ).toEqual(entries);
});
it.each([
  ["../escape", "profile-bundle-invalid"],
  ["/absolute", "profile-bundle-invalid"],
  ["C:/windows", "profile-bundle-invalid"],
  ["a/../b", "profile-bundle-invalid"],
  ["a//b", "profile-bundle-invalid"],
  ["a\\b", "profile-bundle-invalid"],
  [".env", "profile-bundle-sensitive"],
  ["a/.git/config", "profile-bundle-sensitive"],
  ["a/.local/state", "profile-bundle-sensitive"],
  ["a/credentials.json", "profile-bundle-sensitive"],
])("refuses unsafe or sensitive path %s", (path, code) => {
  expect(refusalOf(packTar([entry(path)]))).toMatchObject({ code });
});
it.each([
  [["A/x", "a/y"], "Case/Unicode-conflicting archive paths: A, a"],
  [["\u00e9", "e\u0301"], "Case/Unicode-conflicting archive paths: \u00e9, e\u0301"],
  [["same", "same"], "Duplicate archive path: same"],
  [["a", "a/b"], "File used as an archive parent: a"],
])("refuses the conflicting archive paths %j", (names, message) => {
  expect(refusalOf(packTar(names.map((name) => entry(name))))).toEqual({
    code: "profile-bundle-invalid",
    message,
  });
});
it.each(["1", "2", "3", "4", "6", "x", "g", "L"])(
  "refuses the link, special or extended header type %s before extraction",
  (type) => {
    expect(
      refusalOf(
        unpackTarGzip(
          nodeGzip,
          mutate((header) => (header[156] = type.charCodeAt(0))),
        ),
      ),
    ).toEqual({
      code: "profile-bundle-invalid",
      message:
        "Links, special files and extended archive headers are not supported; materialize regular content first.",
    });
  },
);
const archive = Result.getOrThrow(packTar([entry("safe")]));
const damagedEnd = archive.slice();
damagedEnd[damagedEnd.length - 1] = 1;
const unsigned = archive.slice();
unsigned[0] = 1;
it.each([
  [
    "an unsafe member name",
    mutate((header) => {
      header.fill(0, 0, 100);
      header.set(new TextEncoder().encode("../escape"), 0);
    }),
    "Unsafe relative bundle path: ../escape",
  ],
  [
    "bytes after a field terminator",
    mutate((header) => (header[257] = 0)),
    "Nonzero bytes after a header field terminator.",
  ],
  [
    "a nonzero byte after the name terminator",
    mutate((header) => (header[50] = 1)),
    "Nonzero bytes after a header field terminator.",
  ],
  [
    "a number that is not UTF-8",
    mutate((header) => (header[124] = 128)),
    "Only unsigned octal ustar numbers are supported.",
  ],
  ["an altered header", gzipSync(unsigned), "Archive header checksum mismatch."],
  ["a partial block", gzipSync(archive.subarray(0, 700)), "Truncated archive block."],
  [
    "a name that is not UTF-8",
    mutate((header) => (header[0] = 255)),
    "Archive names must use valid UTF-8.",
  ],
  ["a link target", mutate((header) => (header[157] = 65)), "Archive link targets are forbidden."],
  [
    "a directory that carries data",
    mutate((header) => (header[156] = 53)),
    "Directory carries data: safe",
  ],
  [
    "a member larger than the archive",
    mutate((header) => {
      header.fill(0, 124, 136);
      header.set(new TextEncoder().encode("00000004000"), 124);
    }),
    "Truncated archive member.",
  ],
  [
    "no end-of-archive blocks",
    gzipSync(archive.subarray(0, archive.length - 1024)),
    "Missing end-of-archive blocks.",
  ],
  ["a damaged end-of-archive block", gzipSync(damagedEnd), "Invalid end-of-archive blocks."],
  ["a lone zero block", gzipSync(new Uint8Array(512)), "Invalid end-of-archive blocks."],
])("refuses %s before extraction", (_case, compressed, message) => {
  expect(refusalOf(unpackTarGzip(nodeGzip, compressed))).toEqual({
    code: "profile-bundle-invalid",
    message,
  });
});
it.each([
  [{ compressedBytes: 1 }, "Compressed bundle exceeds the input limit."],
  [{ expandedBytes: 512 }, "Invalid gzip input or expanded bundle exceeds the limit."],
  [{ fileBytes: 1 }, "Archive member exceeds the file limit."],
  [{ entries: 0 }, "Too many archive entries."],
])("bounds the read archive by %j", (overrides, message) => {
  expect(refusalOf(unpackTarGzip(nodeGzip, gzipSync(archive), overrides))).toEqual({
    code: "profile-bundle-limit",
    message,
  });
});
it.each([
  [{ ...entry("safe"), mode: 0o4755 }, "Unsafe mode for safe."],
  [entry("a".repeat(256)), `Path is too long for ustar: ${"a".repeat(256)}`],
])("refuses to write the entry %#", (written, message) => {
  expect(refusalOf(packTar([written]))).toEqual({
    code: "profile-bundle-invalid",
    message,
  });
});
it("reads a regular file whose type flag is the NUL byte", () => {
  expect(
    Result.getOrThrow(
      unpackTarGzip(
        nodeGzip,
        mutate((header) => (header[156] = 0)),
      ),
    )[0]?.kind,
  ).toBe("file");
});

it.each([
  ["magic", "ustaX\0", 257],
  ["version", "01", 263],
])("refuses a header whose ustar %s is not POSIX ustar 00", (_field, value, offset) => {
  expect(
    refusalOf(
      unpackTarGzip(
        nodeGzip,
        mutate((header) => header.set(new TextEncoder().encode(value), offset)),
      ),
    ),
  ).toEqual({
    code: "profile-bundle-invalid",
    message: "Only POSIX ustar bundle headers are supported.",
  });
});

it("refuses header numbers that are not unsigned octal", () => {
  expect(
    refusalOf(
      unpackTarGzip(
        nodeGzip,
        mutate((header) => header.set(new TextEncoder().encode("0000698\0"), 100)),
      ),
    ),
  ).toEqual({
    code: "profile-bundle-invalid",
    message: "Only unsigned octal ustar numbers are supported.",
  });
});

it.each([
  [
    "more entries than a bundle may hold",
    Array.from({ length: 5001 }, (_, index) => entry(`file-${index}`)),
    "Too many archive entries.",
  ],
  [
    "a file larger than a bundle member may be",
    [{ ...entry("large"), bytes: new Uint8Array(8 * 1024 * 1024 + 1) }],
    "File exceeds the bundle limit: large",
  ],
  [
    "files whose total expands past the bundle limit",
    Array.from({ length: 5 }, (_, index) => ({
      ...entry(`part-${index}`),
      bytes: new Uint8Array(7 * 1024 * 1024),
    })),
    "Expanded archive exceeds the bundle limit.",
  ],
])("refuses to write %s", (_case, entries, message) => {
  expect(refusalOf(packTar(entries))).toEqual({ code: "profile-bundle-limit", message });
});
