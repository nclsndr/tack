import type { NextCommand } from "@tackup/definitions";
import { Effect } from "effect";
import type { DoctorCheck } from "../../domain/doctor/doctor-schema.ts";
import { sourceTargetOf } from "../../domain/sources/source-inspection.ts";
import { profileDefinitionFindings } from "../profiles/profile-check.ts";
import type { CommandSnapshot } from "../snapshot/command-snapshot.ts";

/** Flags malformed/unresolved profile declarations independently of applied profile inventories. */
export const profileDefinitionsCheck = Effect.fnUntraced(function* (
  snapshot: CommandSnapshot,
  next: NextCommand,
) {
  const sources = yield* snapshot.sourceInspections;
  const findings = yield* profileDefinitionFindings(sources, yield* snapshot.catalog);
  const errors = findings.filter((finding) => finding.severity === "error");
  // The sources whose files hold a finding, by label: `profile check` resolves their companions.
  const failing = sources.flatMap((source) =>
    source.status === "healthy" &&
    source.origin !== "builtin" &&
    findings.some((finding) => finding.file.startsWith(`${source.registration.canonicalPath}/`))
      ? [sourceTargetOf(source)]
      : [],
  );
  return {
    id: "profile-definitions",
    outcome: errors.length > 0 ? "failed" : findings.length > 0 ? "warning" : "ok",
    message:
      findings.length === 0
        ? "Declared profile definitions are valid and linked."
        : findings
            .map((finding) => `${finding.file}: ${finding.code}: ${finding.message}`)
            .join(" "),
    ...(findings.length === 0
      ? {}
      : {
          subjects: [...new Set(findings.map((finding) => finding.file))],
          next: next(["tack", "profile", "check", ...failing]),
        }),
  } satisfies DoctorCheck;
});
