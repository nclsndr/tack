import { Predicate } from "effect";

/**
 * The state format this release writes, under the envelope key `format`: it is the only number
 * Tack compares. Format 2 can record a resource of kind `agent`, so a release that reads only
 * format 1 asks for an upgrade instead of calling the file corrupt.
 */
export const stateFormat = 2;

/**
 * The state formats this release reads. Format 1 has the layout of format 2 without the `agent`
 * kind, so its documents decode as they are and the next write stores them as format 2.
 */
export const readableStateFormats = [1, stateFormat] as const;

/** The formats this release reads, as a sentence names them: `formats 1 and 2`. */
export const readableStateFormatsText = `formats ${new Intl.ListFormat("en-GB").format(readableStateFormats.map(String))}`;

/** The file name of the state document inside a state directory. */
export const stateFileName = "state.json";

/**
 * What the first field of a state document says about it. `format` names a layout this or a later
 * release writes; anything else is not a state document.
 */
export type StateFirstField =
  | { readonly _tag: "format"; readonly format: number }
  | { readonly _tag: "unrecognized" };

const isEnvelopeNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

/** Routes a parsed document on its first field, the way every state read does. */
export const routeStateDocument = (document: unknown): StateFirstField => {
  if (typeof document !== "object" || document === null || Array.isArray(document))
    return { _tag: "unrecognized" };
  const [key] = Object.keys(document);
  const value: unknown = key === undefined ? undefined : Reflect.get(document, key);
  if (key === "format" && isEnvelopeNumber(value)) return { _tag: "format", format: value };
  return { _tag: "unrecognized" };
};

/**
 * A document of an earlier readable format as the current format, so one schema decodes both; any
 * other document is returned as it is.
 */
export const asCurrentStateFormat = (document: unknown): unknown => {
  const route = routeStateDocument(document);
  return Predicate.isObject(document) === true &&
    route._tag === "format" &&
    route.format !== stateFormat &&
    readableStateFormats.some((format) => format === route.format)
    ? { ...document, format: stateFormat }
    : document;
};
