import { Schema } from "effect";
import { publishedPackageName } from "../execution/published-name.ts";
import { argvLine } from "../hints/next-commands.ts";
import { docsPackageName, globalInstall, InstallKindSchema, type InstallKind } from "./packages.ts";
import type { ReaderEngine } from "./reader-engine.ts";

/**
 * The `upgrade` and `upgrade status` result: what is running, how it was installed, and the command
 * that upgrades it. Tack never upgrades itself: the package manager that installed it does.
 */
export const UpgradeGuideSchema = Schema.Struct({
  kind: Schema.Literal("upgrade-guide"),
  version: Schema.String.annotate({ description: "The plain 0.y.z version that is running." }),
  stamp: Schema.String.annotate({
    description: "The version plus build metadata, as tack --version reports it.",
  }),
  install: InstallKindSchema.annotate({
    description: "How this Tack was installed: npm or bun for a package, source for a checkout.",
  }),
  command: Schema.NullOr(Schema.Array(Schema.String)).annotate({
    description:
      "The command that upgrades this Tack, and its docs reader when one is installed beside it, as argv; null for a checkout, which upgrades by pulling.",
  }),
  message: Schema.String.annotate({ description: "What to do, in one sentence or two." }),
});
export type UpgradeGuide = typeof UpgradeGuideSchema.Type;

/** The step after a package upgrade: the agents' built-in skills still point at the old version. */
const relink = "tack init to point the built-in skills at the new version";

/** The package managers a package install names, as the operator knows them. */
const managers = { npm: "npm", bun: "Bun" } as const;

/**
 * The upgrade guide for one install kind of one version. A docs reader installed beside a package
 * upgrades in the same command, so the two stay at one version.
 */
export const upgradeGuide = (
  install: InstallKind,
  version: string,
  stamp: string,
  engine: ReaderEngine,
): UpgradeGuide => {
  const running = { kind: "upgrade-guide", version, stamp, install } as const;
  if (install === "source")
    return {
      ...running,
      command: null,
      message: `Tack ${stamp} runs from a checkout: pull it and run bun install. To install the checkout as the global tack, run bun run install:local in it.`,
    };
  const command = globalInstall(install, [
    `${publishedPackageName}@latest`,
    ...(engine._tag === "installed" ? [`${docsPackageName}@latest`] : []),
  ]);
  return {
    ...running,
    command,
    message: `Tack ${stamp} was installed with ${managers[install]}, which owns its upgrades. Run ${argvLine(command)}, then ${relink}.`,
  };
};
