import { defineCommand, defineGroup, type HelpRow, previewApply } from "@tackup/definitions";
import { Effect } from "effect";
import { Argument } from "effect/cli";
import { BundleApplyPlanSchema } from "../../features/profiles/bundle-apply.ts";
import {
  BundleExportedSchema,
  BundleExportPlanSchema,
} from "../../features/profiles/bundle-export.ts";
import { BundleInspectionPayloadSchema } from "../../features/profiles/bundle-read.ts";
import { ProfileDeliveryApplicationSchema } from "../../features/profiles/profile-apply.ts";
import { applyRow, copyRow, explicitTargetFlags } from "./profiles.ts";
import { namespaceFrom } from "./target-selector.ts";

/** The `bundle` group: content bundles, the portable files a profile exports. */
export const bundleGroup = defineGroup({
  name: "bundle",
  owner: "core",
  shared: {},
  description:
    "Export a profile to a content bundle, then inspect, check and apply that file on any machine",
});

/** The row `bundle inspect` and `bundle check` share. */
export const bundleReadRow: HelpRow = {
  group: "inspect",
  usage: "bundle inspect|check <file>",
  summary: "read a content bundle's inventory, or check all of it",
};

/** The content bundle that `bundle inspect`, `bundle check` and `bundle apply` read. */
export const bundleFileArgument = Argument.String("file").pipe(
  Argument.withDescription("A content bundle, the .tar.gz file bundle export writes"),
);

/** `tack bundle export`: preview a profile's content bundle, and write it with `--apply`. */
export const bundleExport = defineCommand({
  tag: "bundle-export",
  owner: "core",
  group: bundleGroup,
  grammar: {
    reference: Argument.String("profile").pipe(
      Argument.withDescription("SOURCE:PROFILE, as tack profile lists it"),
    ),
    output: Argument.String("output").pipe(Argument.withDescription("The .tar.gz file to write")),
    ...previewApply,
  },
  operands: { profile: "free", output: "paths" },
  writes: "files",
  payloads: { plan: BundleExportPlanSchema, applied: BundleExportedSchema },
  help: {
    row: copyRow,
    description:
      "Preview a profile's direct and required content, support, prerequisites and sensitive-path findings; --apply writes a new .tar.gz. No code runs",
    examples: [{ command: "tack bundle export tools:ci /artifacts/ci.tar.gz" }],
  },
});

/** `tack bundle inspect`: read a content bundle offline. */
export const bundleInspect = defineCommand({
  tag: "bundle-inspect",
  owner: "core",
  group: bundleGroup,
  grammar: { file: bundleFileArgument },
  operands: { file: "paths" },
  writes: "nothing",
  payloads: { result: BundleInspectionPayloadSchema },
  help: {
    row: bundleReadRow,
    description:
      "Read a content bundle's manifest, files, inventory and setup requirements offline, with no state, fetch or execution; tack bundle check validates all of it",
    examples: [{ command: "tack bundle inspect /artifacts/ci.tar.gz" }],
  },
});

/** `tack bundle apply`: preview a verified bundle's content at one dedicated target. */
export const bundleApply = defineCommand({
  tag: "bundle-apply",
  owner: "core",
  group: bundleGroup,
  grammar: { file: bundleFileArgument, ...explicitTargetFlags },
  decode: ({ projectName, user, targetHome, ...request }) =>
    namespaceFrom({ projectName, user }, true).pipe(
      Effect.map((namespace) => ({
        ...request,
        ...(targetHome === undefined ? {} : { targetHome }),
        namespace,
      })),
    ),
  operands: { file: "paths" },
  writes: "files",
  userTarget: "selected",
  payloads: { plan: BundleApplyPlanSchema, applied: ProfileDeliveryApplicationSchema },
  help: {
    row: applyRow,
    description:
      "Preview a verified bundle at one complete dedicated target; --apply keeps its payloads, registers the sources it brings, whose labels and names no source present may hold, and applies its fixed inventory. --force replaces existing intent only",
    examples: [
      { command: "tack bundle apply /artifacts/ci.tar.gz --project ci --target-root /work/repo" },
    ],
  },
});
