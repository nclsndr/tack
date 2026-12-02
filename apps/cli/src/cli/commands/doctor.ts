import { defineCommand } from "@tackup/definitions";
import { DoctorReportSchema } from "../../domain/doctor/doctor-schema.ts";

/** `tack doctor`: the single read-only health report; no selector, prompt or repair mode. */
export const doctor = defineCommand({
  tag: "doctor",
  owner: "core",
  grammar: {},
  writes: "nothing",
  userTarget: "always",
  stable: true,
  payloads: { result: DoctorReportSchema },
  help: {
    row: {
      group: "inspect",
      usage: "doctor",
      summary: "machine-wide health; each problem names its next command",
    },
    description:
      "Read-only, machine-wide health report: release, state, built-in skill, adapters, sources, declared profile definitions, retained profile inventories, projects, links and what each extension that is on checks. Each problem names its exact next command; any failed check exits 1",
    examples: [{ command: "tack doctor" }, { command: "tack --json doctor" }],
  },
});
