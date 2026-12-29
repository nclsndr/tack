import { stringify } from "yaml";
import { describe, expect, it } from "vitest";
import { mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { testFolder } from "@tackup/test-kit/folders";
import {
  defaultReaderSettings,
  readReaderYaml,
  ReaderConfigurationError,
  resolveReaderSettings,
} from "./config.ts";

const valid = {
  content: [{ root: "working", include: ["**/*.mdx"], exclude: ["fragments/**"] }],
  navigation: {},
  layouts: {},
  components: {},
};

async function fixture(value: unknown = valid) {
  const directory = await testFolder({ "reader.yaml": stringify(value) });
  await mkdir(join(directory, "working"));
  return directory;
}

/** Reads a linked settings file and resolves it, as a docs entry's `reader` link does. */
async function load(directory: string) {
  const path = join(directory, "reader.yaml");
  return resolveReaderSettings(
    defaultReaderSettings(directory, directory),
    await readReaderYaml(path),
    path,
  );
}

describe("reader settings", () => {
  it("rejects a JSON file", async () => {
    const directory = await fixture();
    await writeFile(join(directory, "reader.json"), JSON.stringify(valid));
    await expect(readReaderYaml(join(directory, "reader.json"))).rejects.toThrow(
      `${join(directory, "reader.json")}: reader settings must use a .yaml or .yml file.`,
    );
  });
  it("requires the linked YAML file", async () => {
    const directory = await fixture();
    await rm(join(directory, "reader.yaml"));
    await expect(load(directory)).rejects.toThrow(/reader.yaml.*required/);
  });

  it("resolves declared locations", async () => {
    const directory = await fixture();
    const config = await load(directory);
    expect(config.content[0]?.root).toBe(join(directory, "working"));
    expect(config.sourceRoot).toBe(directory);
  });

  it.each([
    { ...valid, content: [] },
    { ...valid, content: [{ root: "working", include: [], exclude: [] }] },
    { ...valid, content: [{ root: "../outside", include: ["**/*.mdx"], exclude: [] }] },
    { ...valid, content: [{ include: ["**/*.mdx"] }] },
    { ...valid, content: [{ root: "working", include: [" "] }] },
    { ...valid, metadata: {} },
    { ...valid, metadata: { types: ["guide"] } },
    { ...valid, version: 1 },
    { ...valid, title: "unknown field" },
    { ...valid, navigation: { preset: "folders" } },
    { ...valid, components: { preset: "standard" } },
    { ...valid, navigation: { archive: [] } },
    { ...valid, navigation: { archive: ["../outside"] } },
  ])("rejects incomplete, escaping or unknown configuration: %j", async (value) => {
    await expect(load(await fixture(value))).rejects.toBeInstanceOf(ReaderConfigurationError);
  });

  it("completes the settings a file leaves out with the defaults", async () => {
    const directory = await fixture({ content: [{ root: "working" }] });
    const defaults = defaultReaderSettings(directory, directory);
    expect(await load(directory)).toEqual({
      ...defaults,
      settingsPath: join(directory, "reader.yaml"),
      content: defaults.content.map((entry) => ({ ...entry, root: join(directory, "working") })),
    });
    await writeFile(join(directory, "reader.yaml"), "{}\n");
    expect((await load(directory)).content).toEqual(defaults.content);
  });

  it("resolves declared archive folders for folder navigation", async () => {
    const directory = await fixture({
      ...valid,
      navigation: { archive: ["working/archive"] },
    });
    await mkdir(join(directory, "working", "archive"));
    const config = await load(directory);
    expect(config.navigation).toEqual({ archive: [join(directory, "working", "archive")] });
    expect((await load(await fixture())).navigation).toEqual({});
  });

  it("allows custom modules", async () => {
    const directory = await fixture({
      ...valid,
      navigation: { module: "./nav.tsx" },
      layouts: { module: "./layout.tsx" },
      components: { module: "./components.tsx" },
    });
    await Promise.all(
      ["nav.tsx", "layout.tsx", "components.tsx"].map((name) =>
        writeFile(join(directory, name), "export default {}"),
      ),
    );
    const config = await load(directory);
    expect(config.navigation.module).toBe(join(directory, "nav.tsx"));
  });

  it("reports malformed YAML and missing modules actionably", async () => {
    const directory = await fixture();
    await writeFile(join(directory, "reader.yaml"), "{");
    await expect(load(directory)).rejects.toThrow(/valid YAML/);
    await writeFile(
      join(directory, "reader.yaml"),
      stringify({ ...valid, components: { module: "absent.tsx" } }),
    );
    await expect(load(directory)).rejects.toThrow(/absent.tsx/);
  });

  it("refuses a repeated key, naming the key and both of its lines", async () => {
    const directory = await fixture();
    await writeFile(join(directory, "reader.yaml"), `${stringify(valid)}layouts: {}\n`);
    await expect(load(directory)).rejects.toThrow(
      `${join(directory, "reader.yaml")}: The key "layouts" appears twice, at lines 8 and 10. Keep one of them.`,
    );
  });

  it("reports YAML nested too deeply to parse as malformed", async () => {
    const directory = await fixture();
    const depth = 20_000;
    await writeFile(
      join(directory, "reader.yaml"),
      `content: ${"[".repeat(depth)}${"]".repeat(depth)}\n`,
    );
    const failure = load(directory);
    await expect(failure).rejects.toThrow(ReaderConfigurationError);
    await expect(failure).rejects.toThrow(/valid YAML/);
  });

  it("treats absent content roots and archive folders as empty until they exist", async () => {
    const directory = await fixture({
      ...valid,
      content: [
        { root: "working", include: ["**/*.mdx"], exclude: [] },
        { root: "later/notes", include: ["**/*.mdx"], exclude: [] },
      ],
      navigation: { archive: ["working/archive", "later/archive"] },
    });
    const config = await load(directory);
    expect(config.content.map((entry) => entry.root)).toEqual([
      join(directory, "working"),
      join(directory, "later", "notes"),
    ]);
    expect(config.navigation.archive).toEqual([
      join(directory, "working", "archive"),
      join(directory, "later", "archive"),
    ]);
  });

  it("keeps real errors for optional directories that are files, dangling links, escapes or under files", async () => {
    const directory = await fixture({
      ...valid,
      navigation: { archive: ["working/archive"] },
    });
    const outside = await fixture();
    const archive = join(directory, "working", "archive");
    await writeFile(archive, "not a directory");
    await expect(load(directory)).rejects.toThrow(/archive.*must be a directory/);
    await rm(archive);
    await symlink(join(directory, "nowhere"), archive);
    await expect(load(directory)).rejects.toThrow(/archive.*cannot be read/);
    await rm(archive);
    await symlink(outside, join(directory, "working", "archive"));
    await expect(load(directory)).rejects.toThrow(/resolves outside/);
    await rm(archive);
    await symlink(outside, join(directory, "escape"));
    await writeFile(
      join(directory, "reader.yaml"),
      stringify({
        ...valid,
        navigation: { archive: ["escape/later"] },
      }),
    );
    await expect(load(directory)).rejects.toThrow(/resolves outside/);
    await writeFile(join(directory, "plain"), "file");
    await writeFile(
      join(directory, "reader.yaml"),
      stringify({
        ...valid,
        navigation: { archive: ["plain/archive"] },
      }),
    );
    await expect(load(directory)).rejects.toThrow(/plain\/archive/);
  });

  it("reports an optional directory below a dangling link instead of treating it as absent", async () => {
    const directory = await fixture({
      ...valid,
      navigation: { archive: ["dangling/later/archive"] },
    });
    await symlink(join(directory, "nowhere"), join(directory, "dangling"));
    await expect(load(directory)).rejects.toThrow(
      "Reader path dangling/later/archive does not exist or cannot be read. Declare an existing content directory.",
    );
  });

  it("names a missing source module as the module to declare", async () => {
    const directory = await fixture({ ...valid, components: { module: "missing.tsx" } });
    await expect(load(directory)).rejects.toThrow(
      "Reader path missing.tsx does not exist or cannot be read. Declare an existing source module.",
    );
  });

  it("rejects a content file, a source module directory, and symlink escapes", async () => {
    const directory = await fixture();
    const outside = await fixture();
    await writeFile(join(directory, "file.mdx"), "title");
    await writeFile(
      join(directory, "reader.yaml"),
      stringify({
        ...valid,
        content: [{ root: "file.mdx", include: ["**/*.mdx"], exclude: [] }],
      }),
    );
    await expect(load(directory)).rejects.toThrow(/must be a directory/);
    await writeFile(
      join(directory, "reader.yaml"),
      stringify({ ...valid, components: { module: "working" } }),
    );
    await expect(load(directory)).rejects.toThrow(/must be a file/);
    await symlink(outside, join(directory, "outside"));
    await writeFile(
      join(directory, "reader.yaml"),
      stringify({
        ...valid,
        content: [{ root: "outside", include: ["**/*.mdx"], exclude: [] }],
      }),
    );
    await expect(load(directory)).rejects.toThrow(
      "Reader path outside resolves outside the registered source.",
    );
  });

  it("resolves explicitly declared in-source symlinks to the physical source location", async () => {
    const directory = await fixture();
    await symlink(join(directory, "working"), join(directory, "linked"));
    await writeFile(
      join(directory, "reader.yaml"),
      stringify({
        ...valid,
        content: [{ root: "linked", include: ["**/*.mdx"], exclude: [] }],
      }),
    );
    expect((await load(directory)).content[0]?.root).toBe(join(directory, "working"));
  });
});
