import { defineCommand, booleanFlag, optionalFlag } from "@tackup/definitions";
import { Effect } from "effect";
import { Flag } from "effect/cli";
import { ResourceKindSchema } from "../../domain/resources/kinds.ts";
import { CatalogReportSchema } from "../../domain/sources/catalog-report.ts";

/** `tack catalog`: every declared resource and issue, resolved from the registered sources. */
export const catalog = defineCommand({
  tag: "catalog",
  owner: "core",
  grammar: {
    details: booleanFlag(
      "details",
      "Add each resource's authored frontmatter and declaration path",
    ),
    kind: optionalFlag(
      Flag.Literals("kind", ResourceKindSchema.literals),
      "Report only this kind and the issues that can concern it",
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
      "List every resource the registered sources declare, and their issues. To browse and edit selections in a terminal, run tack explore",
    examples: [{ command: "tack catalog" }, { command: "tack catalog --kind script --details" }],
  },
});
