import { readFileSync } from "node:fs";

/** A JSON object's fields, or none for any other value. */
export const record = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && Array.isArray(value) === false
    ? Object.fromEntries(Object.entries(value))
    : {};

/** The fields of the JSON object a file holds. */
export const readJson = (path: string): Readonly<Record<string, unknown>> =>
  record(JSON.parse(readFileSync(path, "utf8")));

/** A field as text, or `undefined` when it holds anything else. */
export const text = (
  fields: Readonly<Record<string, unknown>>,
  name: string,
): string | undefined => {
  const value = fields[name];
  return typeof value === "string" ? value : undefined;
};
