import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const root = join(import.meta.dirname, "../..");
const dockerfile = readFileSync(join(root, "evals/container/Dockerfile"), "utf8");

/** Read a workspace's package.json, relative to the repository root. */
const manifest = (
  path: string,
): {
  name: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
} => JSON.parse(readFileSync(join(root, path), "utf8"));

/** Every workspace under apps/ and packages/, by package name. */
const workspaces = new Map(
  ["apps", "packages"].flatMap((folder) =>
    readdirSync(join(root, folder), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((entry) => {
        const path = `${folder}/${entry.name}/package.json`;
        try {
          return [[manifest(path).name, path] as const];
        } catch {
          return [];
        }
      }),
  ),
);

it("copies the package.json of every workspace that a copied workspace depends on", () => {
  const copied = [...dockerfile.matchAll(/^COPY (\S+\/package\.json) /gm)].map(
    ([, path]) => path ?? "",
  );
  const missing = copied.flatMap((path) => {
    const { dependencies = {}, devDependencies = {} } = manifest(path);
    return Object.entries({ ...dependencies, ...devDependencies })
      .filter(([, version]) => version.startsWith("workspace:"))
      .map(([name]) => workspaces.get(name) ?? name)
      .filter((needed) => !copied.includes(needed));
  });
  expect([...new Set(missing)]).toEqual([]);
});
