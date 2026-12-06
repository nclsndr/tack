import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { packageIds, packageLinks } from "../../../scripts/package/manifest.ts";
import { repositoryRoot } from "#test/support/paths.ts";

const read = (path: string) => readFileSync(join(repositoryRoot, path), "utf8");

/** The major and minor of the Effect version that the workspace catalog pins, such as `4.1`. */
const effectMinor = /"effect": "(\d+\.\d+)\.\d+"/.exec(read("package.json"))?.[1];

/** The license that the root manifest declares, such as `MIT`. */
const license = /"license": "([^"]+)"/.exec(read("package.json"))?.[1];

/** The CI status badge of the main branch, which GitHub serves rather than shields.io. */
const ciBadge = "https://github.com/nclsndr/tack/actions/workflows/ci.yml/badge.svg?branch=main";

/** The shields.io images of the badge row, in order, for the README of one published package. */
const badges = (npmPackage: string) => [
  `https://img.shields.io/npm/v/${npmPackage}`,
  `https://img.shields.io/badge/Effect-${effectMinor}-000000`,
  "https://img.shields.io/badge/TypeScript-strict-3178C6",
  `https://img.shields.io/badge/license-${license}-blue`,
];

const readmes = [
  { file: "README.md", npmPackage: "@tackup/cli" },
  ...packageIds.map((id) => ({
    file: `${packageLinks[id].directory}/npm-readme.md`,
    npmPackage: `@tackup/${id}`,
  })),
];

it.each(readmes)("shows the same current badge row in $file", ({ file, npmPackage }) => {
  const text = read(file);
  const images = [...text.matchAll(/https:\/\/img\.shields\.io\/[^\s")]+/g)].map(([url]) => url);
  expect(images).toEqual(badges(npmPackage));
  expect(text).toContain(`https://www.npmjs.com/package/${npmPackage}`);
  expect(text).toContain(ciBadge);
});

it("claims strict TypeScript only while the shared compiler options are strict", () => {
  expect(read("tsconfig.base.json")).toMatch(/"strict": true/);
});
