import { expect, it } from "vitest";
import { validateBundlePath } from "./bundle-path.ts";
import { refusalOf } from "./bundle-refusal.test-support.ts";

it("accepts an ordinary relative path of exactly 256 UTF-8 bytes", () => {
  expect(refusalOf(() => validateBundlePath(`sources/${"a".repeat(248)}`))).toBeUndefined();
});

it.each([
  ["characters", "a".repeat(257)],
  ["UTF-8 bytes", "é".repeat(129)],
])("refuses a path longer than 256 %s", (_unit, path) => {
  expect(refusalOf(() => validateBundlePath(path))).toEqual({
    code: "profile-bundle-invalid",
    message: "Bundle paths must fit 256 UTF-8 bytes; shorten the authored layout before export.",
  });
});

it.each(["", "a\\b", "C:x", "a\u0000b", "a\u007fb", "a//b", "./a", "a/.."])(
  "refuses the unsafe relative path %j",
  (path) => {
    expect(refusalOf(() => validateBundlePath(path))).toEqual({
      code: "profile-bundle-invalid",
      message: `Unsafe relative bundle path: ${path}`,
    });
  },
);

it.each([".env.local", "a/.ssh/config", "credentials.json", "id_ed25519.pub", "a/state.json"])(
  "refuses the sensitive path %s",
  (path) => {
    expect(refusalOf(() => validateBundlePath(path))).toEqual({
      code: "profile-bundle-sensitive",
      message: `Refused sensitive operator/configuration path: ${path}. Remove it from resource/support content before export.`,
    });
  },
);
