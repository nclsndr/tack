import { Effect } from "effect";
import type { PageRule, SlotFinding } from "@tackup/definitions";
import type { FileSystem, Path } from "effect";
import type { ReaderCorpus } from "../services/reader-corpus.ts";
import { checkDocsFigures } from "./figure-check.ts";

/** Uses the reader's static figure, icon and component validators without executing authored code. */
export const figureDetector: PageRule<ReaderCorpus | FileSystem.FileSystem | Path.Path> = {
  name: "figures",
  inspect: (file) =>
    checkDocsFigures([file]).pipe(
      Effect.map((report) => ({
        details: [
          `Figures (${report.figures})`,
          `Icons (${report.icons})`,
          `Author components (${report.components})`,
        ],
        findings: report.pages.flatMap((page) => [
          ...page.figures.flatMap((figure): ReadonlyArray<SlotFinding> =>
            figure.status === "issues"
              ? [
                  {
                    code: "figure-issues",
                    severity: "error",
                    file: page.path,
                    line: Math.max(1, figure.line),
                    message: `${figure.id}: ${figure.issues.join("; ")}`,
                  },
                ]
              : figure.status === "not-checked"
                ? [
                    {
                      code: "figure-not-checked",
                      severity: "warning",
                      file: page.path,
                      line: Math.max(1, figure.line),
                      message: `${figure.id}: ${figure.reason}`,
                    },
                  ]
                : (figure.unchecked ?? []).map((message) => ({
                    code: "figure-partly-checked",
                    severity: "warning",
                    file: page.path,
                    line: Math.max(1, figure.line),
                    message: `${figure.id}: ${message}`,
                  })),
          ),
          ...page.iconIssues.map((issue): SlotFinding => ({
            code: "icon-unknown",
            severity: "error",
            file: page.path,
            line: Math.max(1, issue.line),
            message: issue.message,
          })),
          ...page.componentIssues.map((issue): SlotFinding => ({
            code: "component-issue",
            severity: "error",
            file: page.path,
            line: Math.max(1, issue.line),
            message: issue.message,
          })),
        ]),
      })),
      Effect.catch((error) =>
        Effect.succeed({
          details: [],
          findings: [
            {
              code: "check-docs-read",
              severity: "error" as const,
              file,
              line: 1,
              message: error.message,
            },
          ],
        }),
      ),
    ),
};
