import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";

const crashPath = process.env["TACK_TEST_CRASH_PATH"];
if (crashPath === undefined) throw new Error("TACK_TEST_CRASH_PATH is required");

/**
 * Runs the whole CLI and kills this process while it writes the file `TACK_TEST_CRASH_PATH`, a path
 * inside a bundle payload: the file is left empty. The copy the apply checks in the temporary folder
 * is written whole, as only a path under the `bundles` folder counts.
 */
const writeFile = fs.writeFile;
fs.writeFile = Object.assign((...args: Parameters<typeof writeFile>) => {
  const target = String(args[0]);
  if (target.includes("/bundles/") && target.endsWith(`/${crashPath}`)) {
    fs.writeFileSync(target, "");
    process.kill(process.pid, "SIGKILL");
  }
  writeFile(...args);
}, writeFile);
syncBuiltinESMExports();

const cli = await import("../../src/bootstrap/main.ts");
cli.runMain();
