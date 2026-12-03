/**
 * Builds the two npm packages into a directory that does not exist yet, and reports them as JSON.
 *
 * Usage: bun scripts/package/build.command.ts <absolute output directory>
 */
import { buildPackages } from "./packages.ts";

const [output] = process.argv.slice(2);
if (output === undefined)
  throw new Error("Pass an absolute output directory that does not exist yet.");
process.stdout.write(`${JSON.stringify(await buildPackages(output))}\n`);
