#!/usr/bin/env bun
// Writes the shared-helper index of the repo-code-quality skill from the shared modules and the CLI's
// view helper modules. A repo test fails until the file matches; run `bun run helpers:reference`.
import {
  sharedHelperIndex,
  sharedHelperIndexPath,
} from "../../apps/cli/test/support/function-scan.ts";

await Bun.write(sharedHelperIndexPath, sharedHelperIndex());
console.log(`Wrote ${sharedHelperIndexPath}`);
