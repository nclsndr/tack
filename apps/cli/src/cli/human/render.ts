import { Option, Schema } from "effect";
import { commandTagOf, type Invocation } from "../commands/index.ts";
import { payloadSchemasOf, payloadSlots } from "../commands/declarations.ts";
import type { PublicEnvelope } from "../envelope/public-outcome.ts";
import type { Style } from "./style.ts";
import type { HumanViewRegistry, Payloads } from "./human-view.ts";
import { diagnosticLines, headerLines, hintLines, sections, withoutPayload } from "./view.ts";

type InvocationTag = Invocation["_tag"];

/**
 * Shows every payload slot as JSON under the header and diagnostics that every view shares. A
 * diagnostic subject the shared lines cannot summarize is kept as compact JSON.
 */
export const renderGeneric = (envelope: PublicEnvelope, style: Style): string =>
  sections(
    headerLines(envelope, undefined, style),
    diagnosticLines(envelope.diagnostics, style),
    ...(["result", "plan", "applied"] as const).map((slot) =>
      envelope[slot] === null
        ? undefined
        : [style.bold(slot), ...JSON.stringify(envelope[slot], null, 2).split("\n")],
    ),
    hintLines(envelope.next, style),
  );

/** Decodes each slot of an envelope once, with the schema its invocation declares for it. */
const payloadsOf = <Tag extends InvocationTag>(tag: Tag, envelope: PublicEnvelope) => {
  const schemas = payloadSchemasOf(tag);
  const payloads = Object.fromEntries(
    payloadSlots.map((slot) => {
      const schema = schemas[slot];
      return [
        slot,
        schema === undefined ? Option.none() : Schema.decodeUnknownOption(schema)(envelope[slot]),
      ];
    }),
  );
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Each slot was decoded with the schema the declaration of `tag` names for it.
  return payloads as Payloads<Tag>;
};

/** Shows an envelope through the view of its invocation, with the payloads decoded for it. */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- `Tag` ties the view to its payloads; a union tag would not type the call.
const renderAs = <Tag extends InvocationTag>(
  tag: Tag,
  views: HumanViewRegistry,
  envelope: PublicEnvelope,
  style: Style,
  details: boolean,
) => views[tag]?.(envelope, payloadsOf(tag, envelope), style, details);

/**
 * Shows an envelope through the dedicated view of the invocation its command names; `undefined`
 * when no command has that name or the view declines the payload. A command of an extension that
 * is off has no view loaded: its refusal shows with the command that turns the extension on.
 */
export const renderDedicated = (
  envelope: PublicEnvelope,
  style: Style,
  views: HumanViewRegistry,
  details = false,
): string | undefined => {
  const tag = commandTagOf(envelope.command);
  if (tag === undefined) return undefined;
  return views[tag] === undefined
    ? withoutPayload(envelope, undefined, style)
    : renderAs(tag, views, envelope, style, details);
};

/** Renders a validated envelope through its dedicated view, or the generic view. */
export const renderHuman = (
  envelope: PublicEnvelope,
  style: Style,
  views: HumanViewRegistry,
  options: { readonly details?: boolean } = {},
): string =>
  // An internal failure carries no payload a dedicated view could read, and every command shows
  // it the same way: the redacted diagnostic and the rerun that prints its cause.
  envelope.classification === "internal"
    ? (withoutPayload(envelope, undefined, style) ?? renderGeneric(envelope, style))
    : (renderDedicated(envelope, style, views, options.details === true) ??
      renderGeneric(envelope, style));

/**
 * The commands a view lists under Next, in order and without repeats. An envelope publishes them
 * as `next` so that a program reads exactly what an operator would be told to run.
 */
export const nextCommandsOf = (
  envelope: PublicEnvelope,
  style: Style,
  views: HumanViewRegistry,
): ReadonlyArray<string> => {
  const commands: string[] = [];
  renderHuman(envelope, { ...style, hint: (hints) => commands.push(...hints) }, views);
  return [...new Set(commands)];
};
