import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { repositoryRoot } from "../support/paths.ts";

const notice =
  "Tack is in alpha. Commands, file formats and the script API change often, and a minor version can break your setup. Read the [release notes](https://github.com/nclsndr/tack/releases) before you upgrade.";

/** A Markdown text on one line, without its quote marks and bold marks. */
const plain = (markdown: string) =>
  markdown.replaceAll(/^> ?/gmu, "").replaceAll("**", "").replaceAll(/\s+/gu, " ");

it.each(["README.md", "apps/cli/README.md", "apps/cli/npm-readme.md"])(
  "gives the same alpha notice in %s",
  (file) => {
    expect(plain(readFileSync(join(repositoryRoot, file), "utf8"))).toContain(notice);
  },
);
