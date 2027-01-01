import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { testFolder } from "@tackup/test-kit/folders";
import {
  type BuiltInFolders,
  builtInsRoot,
  linkedBuiltIns,
  locateBuiltIns,
  materializeBuiltIns,
  pruneBuiltIns,
} from "./release.ts";

/** Built-ins as a checkout ships them: the core's folder, and each extension's elsewhere. */
const shippedIn = (root: string): BuiltInFolders => {
  const core = join(root, "shipped/core");
  const extension = (id: string) => join(root, "shipped", id);
  for (const folder of [core, extension("docs"), extension("scripts")]) {
    mkdirSync(join(folder, "skills"), { recursive: true });
    writeFileSync(join(folder, "tack.yaml"), "version: 1\n");
  }
  writeFileSync(join(core, "skills/use-tack.md"), "first\n");
  return { core, extension };
};

it("keeps built-ins under TACK_BUILTINS_DIR in any run, else in a package's home, whatever the state directory", () => {
  const configured = { HOME: "/home/ada", TACK_BUILTINS_DIR: "/shared", TACK_STATE_DIR: "/state" };
  expect(builtInsRoot(configured, true)).toBe("/shared");
  expect(builtInsRoot(configured, false)).toBe("/shared");
  expect(builtInsRoot({ TACK_BUILTINS_DIR: "arm" }, false)).toBe(join(process.cwd(), "arm"));
  const home = { HOME: "/home/ada", TACK_BUILTINS_DIR: "", TACK_STATE_DIR: "/state" };
  expect(builtInsRoot(home, true)).toBe("/home/ada/.tack/builtins");
  expect(builtInsRoot(home, false)).toBeUndefined();
  for (const homeless of [{}, { HOME: "" }]) expect(builtInsRoot(homeless, true)).toBeUndefined();
});

it("reads the shipped built-ins without a root, and one version's copy of all of them with one", async () => {
  const scratchRoot = await testFolder();
  const shipped = shippedIn(scratchRoot);

  expect(locateBuiltIns(shipped, undefined, "1.2.3")).toBe(shipped);
  const copy = locateBuiltIns(shipped, join(scratchRoot, "builtins"), "1.2.3");

  expect(copy.core).toBe(join(scratchRoot, "builtins/1.2.3"));
  for (const folder of [copy.core, copy.extension("docs"), copy.extension("scripts")])
    expect(readFileSync(join(folder, "tack.yaml"), "utf8")).toBe("version: 1\n");
});

it("copies a version's built-ins once, marks the copy complete and keeps an edit of it", async () => {
  const root = await testFolder();
  const shipped = shippedIn(root);

  const target = materializeBuiltIns(shipped, join(root, "builtins"), "1.2.3");
  expect(target).toBe(join(root, "builtins/1.2.3"));
  expect(readFileSync(join(target, "skills/use-tack.md"), "utf8")).toBe("first\n");
  expect(existsSync(join(target, ".tack-complete"))).toBe(true);

  writeFileSync(join(target, "skills/use-tack.md"), "edited\n");
  expect(materializeBuiltIns(shipped, join(root, "builtins"), "1.2.3")).toBe(target);
  expect(readFileSync(join(target, "skills/use-tack.md"), "utf8")).toBe("edited\n");
});

it("replaces an incomplete copy that an interrupted first run left behind", async () => {
  const root = await testFolder();
  mkdirSync(join(root, "builtins/1.2.3"), { recursive: true });
  writeFileSync(join(root, "builtins/1.2.3/partial"), "");

  const target = materializeBuiltIns(shippedIn(root), join(root, "builtins"), "1.2.3");

  expect(existsSync(join(target, "partial"))).toBe(false);
  expect(readFileSync(join(target, "tack.yaml"), "utf8")).toBe("version: 1\n");
});

it("leaves no staged copy behind when a copy fails halfway", async () => {
  const root = await testFolder();
  const shipped = shippedIn(root);
  const incomplete = { ...shipped, extension: (id: string) => join(root, "missing", id) };
  const builtins = join(root, "builtins");

  expect(() => materializeBuiltIns(incomplete, builtins, "1.2.3")).toThrow("ENOENT");
  expect(readdirSync(builtins)).toEqual([]);
});

it("finds the built-ins versions that links point into, through relative and absolute links", async () => {
  const root = await testFolder();
  const builtins = join(root, "builtins");
  const skills = join(root, "home/.claude/skills");
  mkdirSync(join(builtins, "1.0.0/skills/use-tack"), { recursive: true });
  mkdirSync(join(builtins, "2.0.0/skills/use-tack"), { recursive: true });
  mkdirSync(join(root, "elsewhere"), { recursive: true });
  mkdirSync(skills, { recursive: true });
  symlinkSync("../../../builtins/1.0.0/skills/use-tack", join(skills, "use-tack"));
  symlinkSync(join(builtins, "2.0.0/skills/use-tack"), join(skills, "other"));
  symlinkSync(join(root, "elsewhere"), join(skills, "foreign"));
  symlinkSync(builtins, join(skills, "the-root-itself"));
  writeFileSync(join(skills, "plain.md"), "");

  expect(linkedBuiltIns(builtins, [skills, join(root, "missing")])).toEqual(
    new Set(["1.0.0", "2.0.0"]),
  );
  expect(linkedBuiltIns(join(root, "absent"), [skills])).toEqual(new Set());
});

it("finds a linked version whether the link or the configured root goes through another link", async () => {
  const root = await testFolder();
  const skills = join(root, "home/.claude/skills");
  mkdirSync(join(root, "real/1.0.0/skills/use-tack"), { recursive: true });
  mkdirSync(join(root, "real/2.0.0/skills/use-tack"), { recursive: true });
  mkdirSync(skills, { recursive: true });
  symlinkSync(join(root, "real"), join(root, "alias"));
  symlinkSync(join(root, "alias/1.0.0/skills/use-tack"), join(skills, "through-alias"));
  symlinkSync(join(root, "alias/2.0.0/skills/gone"), join(skills, "dangling"));
  symlinkSync(join(root, "real/3.0.0/skills/use-tack"), join(skills, "through-real"));

  const linked = new Set(["1.0.0", "2.0.0", "3.0.0"]);
  expect(linkedBuiltIns(join(root, "alias"), [skills])).toEqual(linked);
  expect(linkedBuiltIns(join(root, "real"), [skills])).toEqual(linked);
});

it.each([
  ["listed", 0o000],
  ["searched", 0o400],
])("fails rather than miss the links of a folder that cannot be %s", async (_, mode) => {
  const root = await testFolder();
  const skills = join(root, "home/.claude/skills");
  mkdirSync(join(root, "builtins/1.0.0"), { recursive: true });
  mkdirSync(skills, { recursive: true });
  symlinkSync(join(root, "builtins/1.0.0"), join(skills, "use-tack"));
  chmodSync(skills, mode);
  try {
    expect(() => linkedBuiltIns(join(root, "builtins"), [skills])).toThrow("EACCES");
  } finally {
    chmodSync(skills, 0o755);
  }
});

it("prunes copies that are neither running, the newest other, nor linked", async () => {
  const root = join(await testFolder(), "builtins");
  const copy = (version: string, at: number) => {
    mkdirSync(join(root, version), { recursive: true });
    writeFileSync(join(root, version, ".tack-complete"), "");
    utimesSync(join(root, version, ".tack-complete"), at, at);
  };
  copy("1.0.0", 1000);
  copy("2.0.0", 2000);
  copy("3.0.0", 3000);
  copy("4.0.0", 4000);
  mkdirSync(join(root, "5.0.0.staging-42"), { recursive: true });

  expect(pruneBuiltIns(root, "4.0.0", new Set(["1.0.0"]))).toEqual(["2.0.0"]);
  expect(readdirSync(root).toSorted()).toEqual(["1.0.0", "3.0.0", "4.0.0", "5.0.0.staging-42"]);
  expect(pruneBuiltIns(join(root, "absent"), "4.0.0", new Set())).toEqual([]);
});
