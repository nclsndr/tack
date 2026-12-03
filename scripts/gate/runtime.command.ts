/**
 * The runtime gate. It runs one Tack command, a source run or an installed package under Node or
 * Bun, through the operations a user needs from an unrelated directory that holds a hostile `.env`
 * and `bunfig.toml`, with a temporary `HOME` and state. It records every check instead of stopping
 * at the first failure, prints one JSON report, and exits 1 when a check failed.
 *
 * Usage: bun scripts/gate/runtime.command.ts <label> -- <command...>
 * The `GATE_*` variables that set it up are in `runtime/settings.ts`.
 */
import { delimiter } from "node:path";
import { runChecks } from "./runtime/checks.ts";
import { writeFixture } from "./runtime/fixture.ts";
import { makeRecorder, summaryOf } from "./runtime/report.ts";
import { readSettings } from "./runtime/settings.ts";
import { makeTack, makeWorld } from "./runtime/world.ts";

const settings = readSettings(process.argv.slice(2), process.env);
const world = makeWorld(settings);
const recorder = makeRecorder();
writeFixture(world);
await runChecks({ settings, world, tack: makeTack(settings, world), check: recorder.check });

const { label } = settings;
const { results } = recorder;
process.stdout.write(
  `${JSON.stringify({ label, path: settings.path?.split(delimiter), scratch: world.scratch, results }, null, 1)}\n`,
);
process.stdout.write(`${summaryOf(label, results)}\n`);
process.exit(results.every(({ ok }) => ok === true) ? 0 : 1);
