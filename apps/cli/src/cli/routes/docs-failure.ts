import { ExtensionFailure, type HostError, type ReaderEngineStartError } from "@tackup/definitions";
import { asHostFailure, type HostFailure } from "../envelope/errors.ts";
import { Effect, Match, Predicate, Schema } from "effect";
import type { DocsError } from "../../features/docs/docs-error.ts";
import type { ReaderSearchError } from "../../services/reader-corpus.ts";

/** Every failure of its own a docs command can end with. */
type DocsRunError = DocsError | ReaderEngineStartError | ReaderSearchError;

const docsRunErrorTags = ["DocsError", "ReaderEngineStartError", "ReaderSearchError"] as const;

const isDocsRunError = (error: unknown): error is DocsRunError =>
  docsRunErrorTags.some((tag) => Predicate.isTagged(error, tag));

/**
 * Docs failures by code: selection and settings problems are configuration; conditions observed in
 * the filesystem at run time are domain failures. Codes added later default to configuration.
 */
const docsClassifications: { readonly [code: string]: ExtensionFailure["classification"] } = {
  "docs-default-not-attached": "invalid-configuration",
  "docs-default-unset": "invalid-configuration",
  "docs-destination-escape": "invalid-configuration",
  "docs-destination-invalid": "invalid-configuration",
  "docs-resource-ambiguous": "invalid-configuration",
  "docs-resource-invalid": "invalid-configuration",
  "docs-resource-not-attached": "invalid-configuration",
  "docs-destination-changed": "domain",
  "docs-mount-unavailable": "domain",
  "docs-parent-not-directory": "domain",
  "docs-parent-redirected": "domain",
  "docs-project-unavailable": "domain",
  "docs-resource-unavailable": "domain",
  "docs-root-moved": "domain",
  "docs-source-not-registered": "invalid-configuration",
  "docs-source-changed": "domain",
  "docs-verification-failed": "domain",
};

const isJson = Schema.is(Schema.Json);

/** The repair facts of a docs error that are JSON values, without a tag or code of their own. */
const publicFacts = (details: { readonly [key: string]: unknown }) =>
  Object.fromEntries(
    Object.entries(details).filter(
      (entry): entry is [string, Schema.Json] =>
        entry[0] !== "_tag" && entry[0] !== "code" && entry[1] !== undefined && isJson(entry[1]),
    ),
  );

/** Words one docs failure for the envelope. */
const docsFailure = (error: DocsRunError): ExtensionFailure =>
  Match.valueTags(error, {
    DocsError: (docs) =>
      new ExtensionFailure({
        classification: docsClassifications[docs.code] ?? "invalid-configuration",
        code: docs.code,
        message: docs.message,
        details: publicFacts(docs.details ?? {}),
        ...(docs.next === undefined ? {} : { next: docs.next }),
      }),
    ReaderSearchError: (search) =>
      new ExtensionFailure({
        classification: search.kind === "configuration" ? "invalid-configuration" : "internal",
        code: search.kind === "configuration" ? "reader-configuration" : "reader-search-read",
        message: search.message,
      }),
    ReaderEngineStartError: (start) =>
      new ExtensionFailure({
        classification: start.kind === "configuration" ? "invalid-configuration" : "domain",
        code:
          start.kind === "configuration"
            ? "reader-configuration"
            : start.kind === "port-in-use"
              ? "reader-port-in-use"
              : "reader-startup",
        message: start.message,
      }),
  });

/**
 * Ends a docs run with an {@link ExtensionFailure} in place of each failure docs owns, and passes
 * on what its host raised as the core's own failure.
 */
export const withDocsFailures = <A, R>(
  run: Effect.Effect<A, DocsRunError | HostError, R>,
): Effect.Effect<A, HostFailure, R> =>
  run.pipe(
    Effect.mapError((error) => (isDocsRunError(error) ? docsFailure(error) : asHostFailure(error))),
  );
