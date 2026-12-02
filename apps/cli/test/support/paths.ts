import { type ExtensionId, extensionIds } from "@tackup/definitions";
import { Schema } from "effect";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

/** The root of the Tack repository. */
export const repositoryRoot = resolve(import.meta.dirname, "../../../..");

const { packageManager } = Schema.decodeUnknownSync(
  Schema.Struct({ packageManager: Schema.String }),
)(JSON.parse(readFileSync(join(repositoryRoot, "package.json"), "utf8")));

/**
 * Why a test that builds a release cannot run on this Bun, or `undefined` on the pinned one. The
 * release build refuses any Bun but the `packageManager` pin, and CI runs the pin.
 */
export const unpinnedBunReason =
  packageManager === `bun@${Bun.version}`
    ? undefined
    : `The release build needs ${packageManager}; this is bun@${Bun.version}.`;

/** The CLI's source entrypoint, run by Bun. */
export const sourceEntrypoint = join(repositoryRoot, "apps", "cli", "src", "main.ts");

/** The bundled CLI that the global test setup builds once. */
export const builtEntrypoint = join(repositoryRoot, "apps", "cli", "dist", "main.js");

/** The built-in source of one extension in this checkout. */
export const extensionBuiltIn = (id: ExtensionId) =>
  resolve(repositoryRoot, `packages/extension-${id}/builtin`);

/** The built-in source of every extension in this checkout. */
export const extensionBuiltIns = extensionIds.map(extensionBuiltIn);
