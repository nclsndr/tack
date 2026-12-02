import { defineFlagRequest } from "@tackup/definitions";
import { Schema } from "effect";
import { VersionReportSchema } from "../../version.ts";
import { HelpPayloadSchema } from "./command-payloads.ts";

/** `--help`: the grammar of one command path, which the words before the flag name. */
export const helpRequest = defineFlagRequest({
  tag: "help",
  owner: "core",
  flag: "--help",
  request: Schema.Struct({ commandPath: Schema.Array(Schema.String) }),
  payloads: { result: HelpPayloadSchema },
});

/** `--version`: the running Tack's version, which reads no state. */
export const versionRequest = defineFlagRequest({
  tag: "version",
  owner: "core",
  flag: "--version",
  request: Schema.Struct({}),
  payloads: { result: VersionReportSchema },
});

/** The requests a root flag selects, which no command word does. */
export const flagRequestSpecs = [helpRequest, versionRequest] as const;
