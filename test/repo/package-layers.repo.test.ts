import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { importsOf, productionModulesUnder } from "../support/imports.ts";
import { repositoryRoot } from "../support/paths.ts";

/** Whether a layer may load the package a bare specifier names. */
type PackageRule = (specifier: string) => boolean;

type Layer = {
  /** Its folders, ending in `/`, and its modules, by path from the package's `src`. */
  readonly members: ReadonlyArray<string>;
  /** The layers listed before it that it may import, besides its own. */
  readonly imports: ReadonlyArray<string>;
  readonly packages: PackageRule;
};

type PackageLayers = {
  /** The layers, lowest first. */
  readonly layers: Readonly<Record<string, Layer>>;
  /**
   * Imports a layer above its own that are still to fix. The list only shrinks: a fix deletes its
   * line, and the test fails on a line that no longer matches an import.
   */
  readonly baseline: ReadonlyArray<string>;
};

/**
 * A rule that allows these packages and their subpaths. A name that ends in `/` or `:` allows only
 * what follows it: `@tackup/docs/` refuses the reader's React entry, `node:` allows every built-in.
 */
const allowing =
  (...names: ReadonlyArray<string>): PackageRule =>
  (specifier) =>
    names.some((name) =>
      name.endsWith("/") === true || name.endsWith(":") === true
        ? specifier.startsWith(name) === true
        : specifier === name || specifier.startsWith(`${name}/`) === true,
    );

const effectOnly = allowing("effect");
const contracts = allowing("effect", "@tackup/definitions");
const withReader = allowing("effect", "@tackup/definitions", "@tackup/docs/");

/** The lines of source from which a package needs a layer table. */
const layerTableLines = 2000;

/** The layers of each package over {@link layerTableLines} lines of source. */
const packages: Readonly<Record<string, PackageLayers>> = {
  definitions: {
    layers: {
      /** Pure helpers, and the list of extension ids every contract names. */
      shared: { members: ["shared/", "extension/ids.ts"], imports: [], packages: effectOnly },
      /** What a registered source declares, as an extension reads it. */
      sources: { members: ["sources/"], imports: ["shared"], packages: effectOnly },
      /** Command specs and the builder's two halves. */
      command: { members: ["command/"], imports: ["shared"], packages: effectOnly },
      /** What the core hands an extension: its host, slots, failures and view kit. */
      extension: {
        members: ["extension/"],
        imports: ["shared", "sources", "command"],
        packages: effectOnly,
      },
      /** The docs extension's contracts. */
      docs: {
        members: ["docs/"],
        imports: ["shared", "sources", "command", "extension"],
        packages: effectOnly,
      },
      /** The scripts extension's contracts; never the docs extension's. */
      scripts: {
        members: ["scripts/"],
        imports: ["shared", "command", "extension"],
        packages: effectOnly,
      },
      /** The lists that join every extension's specs and project slices. */
      "all-extensions": {
        members: ["extension/specs.ts", "extension/slices.ts"],
        imports: ["shared", "command", "docs", "scripts"],
        packages: effectOnly,
      },
      /** What a profile carries for each extension. */
      profiles: {
        members: ["profiles/"],
        imports: ["shared", "sources", "all-extensions"],
        packages: effectOnly,
      },
      /** The package's entry. */
      entry: {
        members: ["index.ts"],
        imports: [
          "shared",
          "sources",
          "command",
          "extension",
          "docs",
          "scripts",
          "all-extensions",
          "profiles",
        ],
        packages: effectOnly,
      },
    },
    baseline: ["extension/slots.ts -> extension/slices.ts"],
  },
  "extension-docs": {
    layers: {
      /** The tag and interface of each injected capability. */
      services: { members: ["services/"], imports: [], packages: withReader },
      /** Live implementations over the reader; only the CLI's composition root loads them. */
      platform: { members: ["platform/"], imports: ["services"], packages: withReader },
      /** Docs errors, resources, links, selection and availability, which the layers above share. */
      shared: {
        members: [
          "docs-error.ts",
          "docs-resource.ts",
          "docs-links.ts",
          "docs-selection.ts",
          "docs-availability.ts",
          "docs-reader-cache.ts",
        ],
        imports: [],
        packages: withReader,
      },
      /** Reading pages, search and reviews through the reader. */
      reader: { members: ["reader/"], imports: ["services", "shared"], packages: withReader },
      /** Text views. */
      views: { members: ["views/"], imports: ["shared"], packages: contracts },
      /** Use cases, which reach the reader only through services. */
      "use-cases": {
        members: ["docs.ts", "docs-doctor.ts", "explorer.ts", "failure.ts"],
        imports: ["services", "shared"],
        packages: contracts,
      },
      /** Commands, slots and the package's entry. */
      entry: {
        members: ["commands.ts", "slots.ts", "index.ts"],
        imports: ["services", "shared", "reader", "views", "use-cases"],
        packages: contracts,
      },
    },
    baseline: [],
  },
  "extension-scripts": {
    layers: {
      /** The tag and interface of each injected capability. */
      services: { members: ["services/"], imports: [], packages: contracts },
      /** The worker, its protocol and the adapters: the only layer that loads Node or the script API. */
      platform: {
        members: ["platform/"],
        imports: ["services"],
        packages: allowing(
          "effect",
          "@tackup/definitions",
          "@tackup/core",
          "node:",
          "picomatch",
          "sucrase",
        ),
      },
      /** The editor types, whose `tsconfig.json` reading needs the glob matcher. */
      "editor-types": {
        members: ["script-types.ts"],
        imports: [],
        packages: allowing("effect", "@tackup/definitions", "picomatch"),
      },
      /** Text views. */
      views: { members: ["views/"], imports: [], packages: contracts },
      /** Use cases. */
      "use-cases": {
        members: ["execution.ts", "failure.ts", "history-doctor.ts"],
        imports: ["services"],
        packages: contracts,
      },
      /** Commands, slots and the package's entry. */
      entry: {
        members: ["commands.ts", "types-command.ts", "slots.ts", "index.ts"],
        imports: ["services", "editor-types", "views", "use-cases"],
        packages: contracts,
      },
    },
    baseline: [],
  },
  // Small, but listed so that its one layer holds it to Node and Vitest, as its charter row says.
  "test-kit": {
    layers: {
      /** Test folders and text builders for tests with no Effect. */
      kit: {
        members: ["folders.ts", "texts.ts"],
        imports: [],
        packages: allowing("node:", "vitest"),
      },
    },
    baseline: [],
  },
};

/** Packages that keep their own layer test, at `src/architecture.test.ts`. */
const ownLayerTest = ["docs"];

/** A path from a package's `src`, with forward slashes. */
const fromSource = (src: string, path: string) => relative(src, path).replaceAll("\\", "/");

/** The production modules of a package's `src`, each with what it imports, by path from `src`. */
const modulesOf = (name: string) => {
  const src = join(repositoryRoot, "packages", name, "src");
  return productionModulesUnder(src).map((path) => ({
    module: fromSource(src, path),
    specifiers: importsOf(path).map((specifier) =>
      specifier.startsWith(".") === true
        ? fromSource(src, resolve(dirname(path), specifier))
        : specifier,
    ),
  }));
};

/** The layer a module belongs to: a module member wins over the folder that holds it. */
const layerOf = (layers: PackageLayers["layers"], module: string) =>
  Object.keys(layers).find((name) => layers[name]?.members.includes(module) === true) ??
  Object.keys(layers).find(
    (name) =>
      layers[name]?.members.some(
        (member) => member.endsWith("/") === true && module.startsWith(member) === true,
      ) === true,
  );

/** Whether a resolved specifier names a module of the package: a TypeScript path inside `src`. */
const isOwnModule = (specifier: string) =>
  /\.tsx?$/.test(specifier) === true &&
  specifier.startsWith("..") === false &&
  specifier.startsWith("@") === false &&
  specifier.includes(":") === false;

describe.each(Object.entries(packages))("the %s package", (name, { layers, baseline }) => {
  const modules = modulesOf(name);

  it("lists its layers lowest first, each member naming a module or a folder of src", () => {
    const names = Object.keys(layers);
    expect(
      Object.entries(layers).flatMap(([layer, { imports }]) =>
        imports
          .filter(
            (lower) => names.indexOf(lower) < 0 || names.indexOf(lower) >= names.indexOf(layer),
          )
          .map((lower) => `${layer} -> ${lower}`),
      ),
    ).toEqual([]);
    expect(
      Object.values(layers)
        .flatMap(({ members }) => members)
        .filter((member) => modules.some(({ module }) => module.startsWith(member)) === false),
    ).toEqual([]);
  });

  it("places every module in one layer", () => {
    expect(modules.length).toBeGreaterThan(0);
    expect(
      modules.map(({ module }) => module).filter((module) => layerOf(layers, module) === undefined),
    ).toEqual([]);
  });

  it("imports only its own layer and the layers below that its row allows", () => {
    const upward = modules.flatMap(({ module, specifiers }) => {
      const own = layerOf(layers, module) ?? "";
      const allowed = [own, ...(layers[own]?.imports ?? [])];
      return specifiers
        .filter(isOwnModule)
        .filter((target) => allowed.includes(layerOf(layers, target) ?? "") === false)
        .map((target) => `${module} -> ${target}`);
    });

    expect([...new Set(upward)].toSorted()).toEqual(baseline.toSorted());
  });

  it("loads only the packages each layer allows, and no file outside src", () => {
    expect(
      modules.flatMap(({ module, specifiers }) => {
        const allows = layers[layerOf(layers, module) ?? ""]?.packages;
        return specifiers
          .filter((specifier) => isOwnModule(specifier) === false)
          .filter((specifier) => allows?.(specifier) !== true)
          .map((specifier) => `${module} -> ${specifier}`);
      }),
    ).toEqual([]);
  });
});

it(`gives every package over ${layerTableLines} lines of source a layer table`, () => {
  const sourceOf = (name: string) => join(repositoryRoot, "packages", name, "src");
  const large = readdirSync(join(repositoryRoot, "packages"))
    .filter((name) => existsSync(sourceOf(name)) === true)
    .filter(
      (name) =>
        productionModulesUnder(sourceOf(name)).reduce(
          (total, path) => total + readFileSync(path, "utf8").split("\n").length,
          0,
        ) > layerTableLines,
    );

  expect(
    large.filter((name) => name in packages === false && ownLayerTest.includes(name) === false),
  ).toEqual([]);
  expect(
    ownLayerTest.filter(
      (name) => existsSync(join(sourceOf(name), "architecture.test.ts")) === false,
    ),
  ).toEqual([]);
});
