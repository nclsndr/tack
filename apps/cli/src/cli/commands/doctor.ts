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
      "Machine-wide health: release, state, built-in skills, adapters, sources, profiles, projects, links, hook entries and the checks of each extension that is on. Each problem names its next command; a failed check exits 1",
    examples: [{ command: "tack doctor" }, { command: "tack --json doctor" }],
  },
});
