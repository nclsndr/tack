import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isShippedFile } from "@tackup/definitions";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * What each layer folder's modules may load at run time: modules by path from `src`, a folder
 * ending in `/`, and packages by a rule. Type-only imports load nothing and are not checked.
 */
type Layer = {
  readonly modules: readonly string[];
  readonly packages: { readonly rule: string; readonly allows: (name: string) => boolean };
};

/** Packages the browser can load: no Node built-in, and no workspace package, which the payload does not ship. */
const browserPackages = {
  rule: "no node:* or @tackup/* package",
  allows: (name: string) =>
    name.startsWith("node:") === false && name.startsWith("@tackup/") === false,
};

const layers: Readonly<Record<string, Layer>> = {
  /** The domain model the engine and the browser share: pure functions over pages and routes. */
  "model/": {
    modules: ["model/"],
    packages: { rule: "none", allows: () => false },
  },
  /** The engine-browser wire format: endpoints, payload Schemas, the slim and delta codecs. */
  "protocol/": {
    modules: ["protocol/", "model/", "content-version.ts", "authoring/kinds.ts"],
    packages: { rule: "effect only", allows: (name) => name === "effect" },
  },
  /** The analysed corpus a session keeps: each document's facts, the loader, the reader cache's key. */
  "corpus/": {
    modules: ["corpus/", "model/", "source-lines.ts", "write-whole.ts"],
    packages: {
      rule: "node:*, effect and @tackup/definitions",
      allows: (name) =>
        name.startsWith("node:") === true || name === "effect" || name === "@tackup/definitions",
    },
  },
  /** The browser app: shell, router and page registry. */
  "app/": {
    modules: ["app/", "protocol/", "model/", "runtime.tsx"],
    packages: browserPackages,
  },
};

/**
 * Every module outside `app/` that loads one of its modules. The engine names the others only
 * through `readerFile` strings, which Rspack compiles for the browser.
 */
const intoApp = {
  "appearance.tsx": ["app/appearance.ts"],
  "engine.ts": ["app/appearance.ts"],
  "link.tsx": ["app/router.tsx"],
  "runtime.tsx": ["app/router.tsx"],
};

const src = import.meta.dirname;

/** The non-test modules of `src`, each with what it loads: modules by path from `src`, and packages. */
let graph: ReadonlyMap<string, readonly string[]>;

beforeAll(async () => {
  const files = (await readdir(src, { recursive: true })).filter(
    (path) => /\.tsx?$/.test(path) === true && isShippedFile(path) === true,
  );
  graph = new Map(
    await Promise.all(
      files.map(async (path) => {
        const loader = path.endsWith(".tsx") === true ? "tsx" : "ts";
        const imports = new Bun.Transpiler({ loader })
          .scanImports(await readFile(join(src, path), "utf8"))
          .map(({ path: name }) =>
            name.startsWith(".") === true ? join(dirname(path), name) : name,
          );
        return [path, imports] as const;
      }),
    ),
  );
});

const isModule = (name: string) => /\.tsx?$/.test(name) === true && graph.has(name) === true;

describe.each(Object.entries(layers))("the %s layer", (folder, layer) => {
  it("loads only the modules its allow-list names", () => {
    const allowed = (name: string) =>
      layer.modules.some((entry) =>
        entry.endsWith("/") === true ? name.startsWith(entry) === true : name === entry,
      );
    expect(
      [...graph]
        .filter(([path]) => path.startsWith(folder) === true)
        .flatMap(([path, imports]) =>
          imports
            .filter((name) => isModule(name) && allowed(name) === false)
            .map((name) => `${path} → ${name}`),
        ),
    ).toEqual([]);
  });

  it(`loads packages by its rule: ${layer.packages.rule}`, () => {
    expect(
      [...graph]
        .filter(([path]) => path.startsWith(folder) === true)
        .flatMap(([path, imports]) =>
          imports
            .filter((name) => isModule(name) === false && layer.packages.allows(name) === false)
            .map((name) => `${path} → ${name}`),
        ),
    ).toEqual([]);
  });
});

it("lets only the known modules outside app/ load the browser app", () => {
  expect(
    Object.fromEntries(
      [...graph]
        .filter(([path]) => path.startsWith("app/") === false)
        .map(
          ([path, imports]) =>
            [path, imports.filter((name) => name.startsWith("app/") === true)] as const,
        )
        .filter(([, names]) => names.length > 0),
    ),
  ).toEqual(intoApp);
});

it("loads no Node built-in and no workspace package in the browser", () => {
  const seen = new Set<string>();
  const visit = (path: string): void => {
    if (seen.has(path) === true) return;
    seen.add(path);
    (graph.get(path) ?? []).filter(isModule).forEach(visit);
  };
  visit("app/shell.tsx");

  expect(seen).toContain("review-drafts.ts");
  expect(
    [...seen].flatMap((path) =>
      (graph.get(path) ?? [])
        .filter((name) => browserPackages.allows(name) === false)
        .map((name) => `${path} → ${name}`),
    ),
  ).toEqual([]);
});
