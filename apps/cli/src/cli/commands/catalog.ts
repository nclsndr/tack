import { defineCommand } from "@tackup/definitions";
import { Effect } from "effect";
import { Flag } from "effect/cli";
import { ResourceKindSchema } from "../../domain/resources/kinds.ts";
import { CatalogReportSchema } from "../../domain/sources/catalog-report.ts";
import { booleanFlag, optionalFlag } from "./flag-utils.ts";

/** `tack catalog`: every declared resource and issue, resolved from the registered sources. */
export const catalog = defineCommand({
  tag: "catalog",
  owner: "core",
  grammar: {
    details: booleanFlag("details", "Include each resource's complete authored frontmatter"),
    kind: optionalFlag(
      Flag.Literals("kind", ResourceKindSchema.literals),
      "Report only this resource kind and the issues that can concern it",
    ),
  },
  decode: ({ details, kind }) =>
    Effect.succeed({ details, ...(kind === undefined ? {} : { kind }) }),
  writes: "nothing",
  payloads: { result: CatalogReportSchema },
  help: {
    row: {
      group: "inspect",
      usage: "catalog",
      summary: "every resource the sources declare; --kind, --details",
    },
    description:
      "Resolve declared resources and issues; --details adds authored frontmatter and declaration paths; --kind narrows by kind. To browse and edit selections in an interactive terminal, run tack explore.",
    examples: [
      { command: "tack catalog" },
      { command: "tack catalog --details", description: "Include authored frontmatter" },
      { command: "tack catalog --kind script", description: "List declared scripts only" },
    ],
  },
});
