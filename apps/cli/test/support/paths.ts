import { type ExtensionId, extensionIds } from "@tackup/definitions";
import { join, resolve } from "node:path";

/** The root of the Tack repository. */
export const repositoryRoot = resolve(import.meta.dirname, "../../../..");

/** The CLI's source entrypoint, run by Bun. */
export const sourceEntrypoint = join(repositoryRoot, "apps", "cli", "src", "main.ts");

/** The bundled CLI that the global test setup builds once. */
export const builtEntrypoint = join(repositoryRoot, "apps", "cli", "dist", "main.js");

/** The built-in source of one extension in this checkout. */
export const extensionBuiltIn = (id: ExtensionId) =>
  resolve(repositoryRoot, `packages/extension-${id}/builtin`);

/** The built-in source of every extension in this checkout. */
export const extensionBuiltIns = extensionIds.map(extensionBuiltIn);
