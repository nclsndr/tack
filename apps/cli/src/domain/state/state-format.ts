/**
 * The one state format this release reads and writes, under the envelope key `format`: it is the
 * only number Tack compares.
 */
export const stateFormat = 1;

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
