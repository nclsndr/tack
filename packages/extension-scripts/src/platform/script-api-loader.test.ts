import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  compiledModule,
  compileTypeScript,
  extensionlessTarget,
  loadPlan,
  sourceColumn,
} from "./script-api-loader.ts";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});
const scratch = async (files: Readonly<Record<string, string>>) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tack-script-loader-")));
  roots.push(root);
  await Promise.all(
    Object.entries(files).map(async ([path, content]) => {
      await mkdir(join(root, path, ".."), { recursive: true });
      await writeFile(join(root, path), content);
    }),
  );
  return root;
};

describe("TypeScript compilation", () => {
  it("compiles the constructs Node's type stripping refuses", () => {
    const javascript = compileTypeScript(
      [
        'import { Shape } from "./shape";',
        "enum Tone { Warm, Dry }",
        "class Greeter { constructor(private readonly name: string) {} }",
        "export const shape: Shape = { tone: Tone.Dry };",
        "export const greeter = new Greeter('Ada');",
        "export const Badge = () => <b>ok</b>;",
      ].join("\n"),
      "/source/scripts/mixed.tsx",
    );

    expect(javascript).not.toContain('from "./shape"');
    expect(javascript).toContain("Tone[Tone[");
    expect(javascript).toContain("this.name = name");
    expect(javascript).toContain("react/jsx-runtime");
  });
});

describe("resolution", () => {
  it("finds the file an extensionless relative import names", async () => {
    const root = await scratch({ "lib/util.ts": "", "lib/index.tsx": "", "data.js": "" });
    const parent = pathToFileURL(join(root, "main.ts")).href;

    expect(extensionlessTarget("./lib/util", parent)).toBe(
      pathToFileURL(join(root, "lib/util.ts")).href,
    );
    expect(extensionlessTarget("./lib", parent)).toBe(
      pathToFileURL(join(root, "lib/index.tsx")).href,
    );
    expect(extensionlessTarget("./data", parent)).toBe(pathToFileURL(join(root, "data.js")).href);
    expect(extensionlessTarget("./absent", parent)).toBeUndefined();
    expect(extensionlessTarget("package", parent)).toBeUndefined();
    expect(extensionlessTarget("./lib/util", undefined)).toBeUndefined();
  });
});

describe("loading", () => {
  it("compiles a script's own TypeScript, adds the JSON attribute, and leaves the rest", () => {
    expect(loadPlan("file:///source/scripts/run.ts", {})).toBe("compile");
    expect(loadPlan("file:///source/scripts/view.tsx", {})).toBe("compile");
    expect(loadPlan("file:///source/node_modules/lib/index.ts", {})).toBe("default");
    expect(loadPlan("file:///source/data.json", {})).toBe("json");
    expect(loadPlan("file:///source/data.json", { importAttributes: { type: "json" } })).toBe(
      "default",
    );
    expect(loadPlan("node:fs", {})).toBe("default");
  });

  it("turns a column of a compiled line into the column of the same code in its source", async () => {
    const line =
      "export const teams = (manifest: Manifest): ReadonlyArray<string> => manifest.owners!.map((owner: Owner) => owner.team);";
    const root = await scratch({ "run.ts": `type Owner = { team: string };\n${line}\n` });
    const path = join(root, "run.ts");
    const { source } = compiledModule(pathToFileURL(path).href);
    const generated = source.split("\n")[1] ?? "";

    // The types before `.map` are gone from the compiled line, so its column is smaller.
    expect(generated.indexOf(".map")).toBeLessThan(line.indexOf(".map"));
    expect(sourceColumn(path, 2, generated.indexOf(".map") + 1)).toBe(line.indexOf(".map") + 1);
    expect(sourceColumn(path, 2, generated.indexOf("owner.team") + 1)).toBe(
      line.indexOf("owner.team") + 1,
    );
  });

  it.each([
    ["a module it never compiled", "never.ts", 1, 7],
    ["a line past the compiled module's end", "run.ts", 99, 7],
  ])("keeps the column of %s", async (_case, file, line, column) => {
    const root = await scratch({ "run.ts": "export const value: number = 1;\n" });
    compiledModule(pathToFileURL(join(root, "run.ts")).href);

    expect(sourceColumn(join(root, file), line, column)).toBe(column);
  });

  it("keeps the column of a compiled line its source does not contain in order", async () => {
    const root = await scratch({ "run.ts": "enum Tone { Warm }\n" });
    const path = join(root, "run.ts");
    const generated = compiledModule(pathToFileURL(path).href).source.split("\n")[0] ?? "";

    expect(sourceColumn(path, 1, generated.length)).toBe(generated.length);
  });

  it("reads and compiles a script's own module", async () => {
    const root = await scratch({ "run.ts": "export const value: number = 1;\n" });

    expect(compiledModule(pathToFileURL(join(root, "run.ts")).href)).toEqual({
      format: "module",
      source: expect.stringContaining("export const value = 1"),
      shortCircuit: true,
    });
  });
});
