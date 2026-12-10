import { Option } from "effect";
import { diagnosticLines, headerLines, hintLines, issueLines, sections } from "./view.ts";
import type { HumanView } from "./human-view.ts";

/**
 * Shows one combined file:line authoring report, using the same findings that determine exit
 * status, for `source check`, `profile check` and `bundle check` alike.
 */
export const renderCheck: HumanView<"source-check" | "profile-check" | "bundle-check"> = (
  envelope,
  { result },
  style,
) => {
  if (Option.isNone(result) === true) return undefined;
  const report = result.value;
  return sections(
    headerLines(envelope, undefined, style),
    [
      `Checks ${report.summary.checked} · errors ${report.summary.errors} · warnings ${report.summary.warnings}`,
    ],
    report.checks.flatMap((check, index) => [
      ...(index === 0 ? [] : [""]),
      `${check.kind} ${style.path(check.path)}`,
      ...check.details.map((detail) => `  ${detail}`),
    ]),
    report.findings.flatMap((finding) => [
      `${style.path(finding.file)}:${finding.line}`,
      ...issueLines(finding, 2, style),
      ...(finding.remedy === undefined ? [] : [`  Fix: ${finding.remedy}`]),
    ]),
    // A clean report has nothing left to repeat for, nor one whose findings are only sources
    // the run did not read: the command in Next checks them, and no file needs a fix.
    report.findings.every(({ code }) => code === "nested-source-not-read")
      ? []
      : [`Fix the files, run tack ${envelope.command} again, and repeat until clean.`],
    // Such as the documents an off extension would check, or a word checked as a folder.
    diagnosticLines(envelope.diagnostics, style),
    hintLines(envelope.next, style),
  );
};
