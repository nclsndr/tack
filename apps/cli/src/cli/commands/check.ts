import { defineCommand, type HelpRow } from "@tackup/definitions";
import { Effect } from "effect";
import { Argument } from "effect/cli";
import { CheckReportSchema } from "../../domain/check/check-schema.ts";
import { bundleGroup, bundleReadRow } from "./bundles.ts";
import { profileGroup } from "./profiles.ts";

/** The row `source check` and `profile check` share. */
const checkRow: HelpRow = {
  group: "set-up",
  usage: "source check | profile check [target...]",
  summary: "check a source with its profiles and pages, or profiles alone",
};

/** Targets that default to the current folder, as a bare check checks it. */
const targetsArgument = (description: string) =>
  Argument.String("target").pipe(Argument.variadic(), Argument.withDescription(description));

const orCurrentFolder = ({ targets }: { readonly targets: ReadonlyArray<string> }) =>
  Effect.succeed({ targets: targets.length === 0 ? ["."] : targets });

/** `tack source check`: the declaration, resources, edges, profiles and pages of each source. */
export const sourceCheck = defineCommand({
  tag: "source-check",
  owner: "core",
  grammar: {
    targets: targetsArgument(
      "A source: the path of its folder or of a file in it, its registration ID or its label. Defaults to the current folder",
    ),
  },
  decode: orCurrentFolder,
  operands: { target: "source-targets" },
  writes: "nothing",
  payloads: { result: CheckReportSchema },
  help: {
    row: checkRow,
    description:
      "Check each source, or the source of the current folder when none is given: its tack.yaml, resources, dependency edges, profiles and, with an extension on, its pages. A path is checked without state or registration, so CI needs no tack init; a registration ID or a label reads the registrations, read-only, and resolves companion sources from them. A one-word target that names no registration is checked as the folder of that name, and the report says so. One file:line report; errors exit 1, warnings exit 0. No authored code runs.",
    examples: [
      { command: "tack source check", description: "Check the source of the current folder" },
      { command: "tack source check tools", description: "Check the registered source tools" },
      { command: "tack source check . ../helpers" },
    ],
  },
});

/** `tack profile check`: one declared profile, or every profile of a source. */
export const profileCheck = defineCommand({
  tag: "profile-check",
  owner: "core",
  group: profileGroup,
  grammar: {
    targets: targetsArgument(
      "A profile: SOURCE:PROFILE as tack profile lists it, or the path of its YAML file; a source's label, ID or folder checks each of its profiles. Defaults to the current folder",
    ),
  },
  decode: orCurrentFolder,
  operands: { target: "source-targets" },
  writes: "nothing",
  payloads: { result: CheckReportSchema },
  help: {
    row: checkRow,
    description:
      "Check one declared profile, or every profile of a source: its structure, source linkage and direct and required inventory. SOURCE:PROFILE reads the registrations, read-only, so companion sources resolve as they do for apply. A profile file by path is checked without state: add the folder of each companion source as another target.",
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
  grammar: { file: Argument.String("file") },
  operands: { file: "paths" },
  writes: "nothing",
  payloads: { result: CheckReportSchema },
  help: {
    row: bundleReadRow,
    description:
      "Check a content bundle without state, its original sources or a fetch: its manifest, inventory and every file of its payload. One file:line report; errors exit 1.",
    examples: [{ command: "tack bundle check /artifacts/ci.tar.gz" }],
  },
});
