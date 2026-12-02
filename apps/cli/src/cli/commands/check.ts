import { defineCommand } from "@tackup/definitions";
import { Effect } from "effect";
import { Argument } from "effect/cli";
import { CheckReportSchema } from "../../domain/check/check-schema.ts";

/** `tack check`: one stateless authoring loop for sources, profile files, bundles and pages. */
export const check = defineCommand({
  tag: "check",
  owner: "core",
  grammar: {
    paths: Argument.String("path").pipe(
      Argument.variadic(),
      Argument.withDescription(
        "Source folder/tack.yaml, profile YAML, .tar.gz bundle, or Markdown page; include companion source folders for cross-source profile linkage. Defaults to the current folder",
      ),
    ),
  },
  decode: ({ paths }) => Effect.succeed({ paths: paths.length === 0 ? ["."] : paths }),
  operands: { path: "directories" },
  writes: "nothing",
  payloads: { result: CheckReportSchema },
  help: {
    row: {
      group: "set-up",
      usage: "check [path...]",
      summary: "check sources, profile files and bundles without state",
    },
    description:
      "Detect and check each path, or the current folder when none is given, without state, registration, network or executing authored code. Sources include resources, dependency edges and profile definitions, and the rules of each extension that is on. Pass companion source folders together. One file:line report; errors exit 1, warnings exit 0.",
    examples: [
      { command: "tack check" },
      { command: "tack check /sources/tools /sources/helpers" },
      {
        command:
          "tack check /sources/tools/profiles/ci.yaml /sources/helpers pages/architecture.mdx /artifacts/ci.tar.gz",
      },
    ],
  },
});
