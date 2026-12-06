import { Option, Schema } from "effect";
import { UserLinkedExcludeSchema } from "../../domain/choices/choice-schema.ts";
import type { ManagedLinkTarget } from "../../domain/links/managed-link-schema.ts";
import { argvLine } from "../../domain/hints/next-commands.ts";
import { pickReference } from "../../features/sources/resource-reference.ts";
import { commandLine, userExcludeCommand } from "./command-line.ts";
import { selectorFlags } from "@tackup/definitions";

/** A resource address the hints name by `source:kind:name`. */
type HintAddress = {
  readonly kind: string;
  readonly name: string;
  readonly sourceRegistrationId: string;
};

/**
 * One `tack pick exclude` command per candidate of a selection collision: excluding all but one
 * resolves it. Each candidate is named by `source:kind:name`, its source as the caller prefers (a
 * label for a person, a registration ID where identifiers must stay stable), and the namespace
 * flag comes from the collision's own target so that the command changes the namespace that
 * selected the candidates.
 */
export const collisionExcludeCommands = (
  subject: {
    readonly target: ManagedLinkTarget;
    readonly addresses: ReadonlyArray<HintAddress>;
  },
  source: (sourceRegistrationId: string) => string,
): ReadonlyArray<string> =>
  subject.addresses.map((address) =>
    commandLine("pick-exclude", pickReference(source, address), ...selectorFlags(subject.target)),
  );

const decodeUserLinkedExclude = Schema.decodeUnknownOption(
  Schema.Struct({ subject: UserLinkedExcludeSchema }),
);

/**
 * One `tack pick exclude … --user` command per `project-exclude-linked-for-user` diagnostic: a
 * project cannot hide what the user namespace links, so the user exclude is the one that turns
 * the resource off, everywhere.
 */
export const userExcludeCommands = (
  diagnostics: ReadonlyArray<{ readonly code: string; readonly details?: unknown }>,
  source: (sourceRegistrationId: string) => string,
): ReadonlyArray<string> =>
  diagnostics
    .filter((diagnostic) => diagnostic.code === "project-exclude-linked-for-user")
    .flatMap((diagnostic) => Option.toArray(decodeUserLinkedExclude(diagnostic.details)))
    .map(({ subject: { address } }) =>
      argvLine(userExcludeCommand(pickReference(source, address))),
    );
