import { Effect } from "effect";
import type { DocumentRule, SlotFinding } from "@tackup/definitions";
import type { FileSystem, Path } from "effect";
import type { ReaderCorpus } from "../services/reader-corpus.ts";
import { checkDocsFigures } from "./figure-check.ts";

/** Uses the reader's static figure, icon, component and frontmatter validators without executing authored code. */
export const figureDetector: DocumentRule<ReaderCorpus | FileSystem.FileSystem | Path.Path> = {
  name: "figures",
  inspect: (file) =>
    checkDocsFigures([file]).pipe(
      Effect.map((report) => ({
        details: [
          `Figures (${report.figures})`,
          `Icons (${report.icons})`,
          `Author components (${report.components})`,
        ],
        findings: report.documents.flatMap((document) => [
          ...document.figures.flatMap((figure): ReadonlyArray<SlotFinding> =>
            figure.status === "issues"
              ? [
                  {
                    code: "figure-issues",
                    severity: "error",
                    file: document.path,
                    line: Math.max(1, figure.line),
                    message: `${figure.id}: ${figure.issues.join("; ")}`,
                  },
                ]
              : figure.status === "not-checked"
                ? [
                    {
                      code: "figure-not-checked",
                      severity: "warning",
                      file: document.path,
                      line: Math.max(1, figure.line),
                      message: `${figure.id}: ${figure.reason}`,
                    },
                  ]
                : (figure.unchecked ?? []).map((message) => ({
                    code: "figure-partly-checked",
                    severity: "warning",
                    file: document.path,
                    line: Math.max(1, figure.line),
                    message: `${figure.id}: ${message}`,
                  })),
          ),
          ...document.iconIssues.map((issue): SlotFinding => ({
            code: "icon-unknown",
            severity: "error",
            file: document.path,
            line: Math.max(1, issue.line),
            message: issue.message,
          })),
          ...document.componentIssues.map((issue): SlotFinding => ({
            code: "component-issue",
            severity: "error",
            file: document.path,
            line: Math.max(1, issue.line),
            message: issue.message,
          })),
          ...document.metadataIssues.map((issue): SlotFinding => ({
            code: "metadata-unreadable",
            severity: "warning",
            file: document.path,
            line: issue.line,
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
