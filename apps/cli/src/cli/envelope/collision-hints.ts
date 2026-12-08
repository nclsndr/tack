import { Option, Schema } from "effect";
import { UserLinkedExcludeSchema } from "../../domain/choices/choice-schema.ts";
import type { ManagedLinkTarget } from "../../domain/links/managed-link-schema.ts";
import { argvLine } from "../../domain/hints/next-commands.ts";
import { pickReference } from "../../domain/references/resource-reference.ts";
import {
  resourceAddressIdentity,
  type ResourceAddress,
} from "../../domain/sources/catalog-schema.ts";
import { commandLine, userExcludeCommand } from "./command-line.ts";
import { selectorFlags } from "@tackup/definitions";

/**
 * One `tack pick` command per candidate of a selection collision. A candidate that a selected
 * resource requires gets an include, which wins over a default-selected twin; an exclude of it
 * would block its requester. Every other candidate gets an exclude: excluding all but one resolves
 * the collision. Each candidate is named by `source:kind:name`, its source as the caller prefers (a
 * label for a person, a registration ID where identifiers must stay stable), and the namespace
 * flag comes from the collision's own target so that the command changes the namespace that
 * selected the candidates.
 */
export const collisionCommands = (
  subject: {
    readonly target: ManagedLinkTarget;
    readonly addresses: ReadonlyArray<ResourceAddress>;
    readonly required?: ReadonlyArray<ResourceAddress>;
  },
  source: (sourceRegistrationId: string) => string,
): ReadonlyArray<string> => {
  const required = new Set((subject.required ?? []).map(resourceAddressIdentity));
  return subject.addresses.map((address) =>
    commandLine(
      required.has(resourceAddressIdentity(address)) ? "pick-include" : "pick-exclude",
      pickReference(source, address),
      ...selectorFlags(subject.target),
    ),
  );
};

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
