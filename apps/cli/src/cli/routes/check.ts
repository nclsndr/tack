import { Effect } from "effect";
import { resourceKinds } from "../../domain/resources/kinds.ts";
import { checkPaths } from "../../features/check/check-paths.ts";
import { filledSlots } from "../../features/slots/extension-slots.ts";
import { EnabledExtensions } from "../commands/enabled-extensions.ts";
import { toJson } from "../envelope/outcomes.ts";
import { check } from "../commands/check.ts";
import { renderCheck } from "../human/check.ts";
import { implement } from "./route.ts";

/**
 * Says that the extension owning Markdown pages is off, so `tack check` found pages and ran none of
 * its rules on them, and how to turn it on.
 */
const pageRulesOff = (extension: string, pages: ReadonlyArray<string>) => ({
  code: "extension-needed",
  details: {
    extension,
    kinds: ["docs"],
    paths: [...pages],
    next: ["tack", "extension", "enable", extension],
  },
  message: `tack check found ${pages.length === 1 ? "a docs page" : `${pages.length} docs pages`}, which the ${extension} extension checks, and it is off on this machine. Run tack extension enable ${extension} to check their figures, icons and components.`,
  severity: "info" as const,
});

/** `tack check`: no HOME or state is resolved for file validation; enabled extensions add rules. */
export const checkCommand = implement(check, {
  stateless: true,
  view: renderCheck,
  run: (invocation) =>
    Effect.gen(function* () {
      const enabled = [...(yield* EnabledExtensions)];
      const rules = yield* filledSlots(enabled, "checkRules");
      const report = yield* checkPaths(invocation.paths, {
        documentationDetectors: rules.flatMap(({ fill }) => fill),
      });
      const pageOwner = resourceKinds.docs.owner;
      const pages = report.checks.filter((item) => item.kind === "docs").map((item) => item.path);
      return {
        classification: report.summary.errors > 0 ? ("domain" as const) : ("success" as const),
        diagnostics:
          enabled.includes(pageOwner) || pages.length === 0 ? [] : [pageRulesOff(pageOwner, pages)],
        // The commands each finding's remedy names, such as source add for a folder of skills.
        next: report.findings.flatMap((finding) => finding.next ?? []),
        result: toJson(report),
      };
    }),
});
