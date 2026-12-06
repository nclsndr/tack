import { experimentalVersionPattern } from "../version/experimental.ts";

/** The lowest Node minor the packages run on: the newest of Node 22, which CI gates. */
export const nodeFloor = "22.23";

/** The published packages by the folder a build writes them to. */
export const packageIds = ["cli", "docs"] as const;
export type PackageId = (typeof packageIds)[number];

/** Where each published package lives in the repository and on the website, and how npm finds it. */
export const packageLinks = {
  cli: {
    directory: "apps/cli",
    homepage: "https://tackup.dev",
    keywords: [
      "tack",
      "agent-harness",
      "agent-skills",
      "ai-agents",
      "claude-code",
      "cli",
      "cline",
      "codex",
      "coding-agents",
      "cursor",
      "developer-tools",
      "dotfiles",
      "gemini-cli",
      "github-copilot",
      "opencode",
    ],
  },
  docs: {
    directory: "packages/docs",
    homepage: "https://tackup.dev/docs/reference/docs",
    keywords: ["tack", "coding-agents", "docs-reader", "documentation", "mdx"],
  },
} as const satisfies Readonly<
  Record<
    PackageId,
    {
      readonly directory: string;
      readonly homepage: string;
      readonly keywords: ReadonlyArray<string>;
    }
  >
>;

/**
 * The manifest of one published package: its own fields, its links, and what both packages share.
 * npm trusted publishing compares `repository.url` with the repository exactly, case included;
 * `repository.directory` names the package's folder in it.
 */
export const packageManifest = (
  id: PackageId,
  own: Readonly<Record<string, unknown>>,
  version: string,
): Readonly<Record<string, unknown>> => ({
  ...own,
  version,
  license: "MIT",
  author: { name: "nclsndr", url: "https://github.com/nclsndr" },
  keywords: packageLinks[id].keywords,
  homepage: packageLinks[id].homepage,
  repository: {
    type: "git",
    url: "git+https://github.com/nclsndr/tack.git",
    directory: packageLinks[id].directory,
  },
  bugs: { url: "https://github.com/nclsndr/tack/issues" },
  type: "module",
  files: ["dist"],
  engines: { node: `>=${nodeFloor}` },
  publishConfig: { access: "public" },
});

/**
 * The version a build stamps: the checkout's, or the Experimental version that
 * `TACK_PACKAGE_VERSION` names. A plain release never takes its version from the environment.
 */
export const packageVersion = (checkout: string, override: string | undefined): string => {
  if (override === undefined) return checkout;
  if (experimentalVersionPattern.test(override) === false)
    throw new Error(
      `TACK_PACKAGE_VERSION is "${override}", not an Experimental version such as 0.1.1-exp.pr140.g2cc0baa.`,
    );
  return override;
};

/** The manifest fields that make a package manager install something beside a package. */
const installedFields = [
  "dependencies",
  "optionalDependencies",
  "peerDependencies",
  "bundleDependencies",
  "bundledDependencies",
] as const;

/** Every package an install of this manifest brings, in field order; none when it stands alone. */
export const runtimeDependencies = (
  manifest: Readonly<Record<string, unknown>>,
): ReadonlyArray<string> =>
  installedFields.flatMap((field): ReadonlyArray<string> => {
    const listed = manifest[field];
    if (Array.isArray(listed)) return listed.map(String);
    return typeof listed === "object" && listed !== null ? Object.keys(listed) : [];
  });
