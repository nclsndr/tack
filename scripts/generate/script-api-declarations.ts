import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkout } from "../shared/checkout.ts";
import { run } from "../shared/process.ts";

/** The declarations `tsc` emits for the script API, with internal names stripped. */
export const emitScriptApiDeclarations = (): string => {
  const output = mkdtempSync(join(tmpdir(), "tack-script-api-"));
  run(join(checkout, "node_modules/.bin/tsc"), [
    "--ignoreConfig",
    "--declaration",
    "--emitDeclarationOnly",
    "--stripInternal",
    "--strict",
    "--skipLibCheck",
    "--target",
    "es2022",
    "--module",
    "nodenext",
    "--outDir",
    output,
    join(checkout, "packages/core/src/script-api.ts"),
  ]);
  return readFileSync(join(output, "script-api.d.ts"), "utf8");
};
