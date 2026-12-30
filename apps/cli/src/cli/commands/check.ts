import { defineCommand, type HelpRow } from "@tackup/definitions";
import { Effect } from "effect";
import { Argument } from "effect/cli";
import { CheckReportSchema } from "../../domain/check/check-schema.ts";
import { bundleFileArgument, bundleGroup, bundleReadRow } from "./bundles.ts";
import { profileGroup } from "./profiles.ts";

/** The row `source check` and `profile check` share. */
const checkRow: HelpRow = {
  group: "set-up",
  usage: "source check | profile check [target...]",
  summary: "check a source with its profiles and documents, or profiles alone",
};

/** Targets that default to the current folder, as a bare check checks it. */
const targetsArgument = (description: string) =>
  Argument.String("target").pipe(Argument.variadic(), Argument.withDescription(description));

const orCurrentFolder = ({ targets }: { readonly targets: ReadonlyArray<string> }) =>
  Effect.succeed({ targets: targets.length === 0 ? ["."] : targets });

/** `tack source check`: the declaration, resources, edges, profiles and documents of each source. */
export const sourceCheck = defineCommand({
  tag: "source-check",
  owner: "core",
  grammar: {
    targets: targetsArgument(
      "A source: its folder or a file in it, its registration ID or its label. Defaults to the current folder",
    ),
  },
  decode: orCurrentFolder,
  operands: { target: "source-targets" },
  writes: "nothing",
  payloads: { result: CheckReportSchema },
  help: {
    row: checkRow,
    description:
      "Check each source's tack.yaml, resources, the scripts its hooks name beside their file, dependency edges, profiles and, with an extension on, its documents. A path needs no state, so CI needs no tack init; an ID or label reads the registrations to resolve companion sources. A one-word target that names no registration is checked as a folder. One file:line report; errors exit 1, warnings exit 0. No authored code runs",
    examples: [{ command: "tack source check" }, { command: "tack source check tools ../helpers" }],
  },
});

/** `tack profile check`: one declared profile, or every profile of a source. */
export const profileCheck = defineCommand({
  tag: "profile-check",
  owner: "core",
  group: profileGroup,
  grammar: {
    targets: targetsArgument(
      "SOURCE:PROFILE or a profile file path; a source checks each of its profiles. Defaults to the current folder",
    ),
  },
  decode: orCurrentFolder,
  operands: { target: "source-targets" },
  writes: "nothing",
  payloads: { result: CheckReportSchema },
  help: {
    row: checkRow,
    description:
      "Check a profile's structure, source linkage and direct and required inventory. SOURCE:PROFILE resolves companion sources from the registrations; a profile file path is checked without state, so add each companion source's folder as another target",
    examples: [
      { command: "tack profile check tools:ci" },
      { command: "tack profile check profiles/ci.yaml ../helpers" },
    ],
  },
});

/** `tack bundle check`: a content bundle's manifest, inventory and payload, offline. */
export const bundleCheck = defineCommand({
  tag: "bundle-check",
  owner: "core",
  group: bundleGroup,
  grammar: { file: bundleFileArgument },
  operands: { file: "paths" },
  writes: "nothing",
  payloads: { result: CheckReportSchema },
  help: {
    row: bundleReadRow,
    description:
      "Check a content bundle's manifest, inventory and every payload file, with no state, original source or fetch. One file:line report; errors exit 1",
    examples: [{ command: "tack bundle check /artifacts/ci.tar.gz" }],
  },
});
