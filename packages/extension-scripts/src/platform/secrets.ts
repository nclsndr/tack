import { Config, ConfigProvider, Effect, Option } from "effect";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { literalPattern } from "./literal-pattern.ts";

/** Only execution essentials are inherited by a worker; secrets travel privately. */
export const minimalWorkerEnvironment = (environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  Object.fromEntries(
    ["PATH", "HOME", "TMPDIR", "TEMP", "TMP", "SystemRoot"].flatMap((name) =>
      environment[name] === undefined ? [] : [[name, environment[name]]],
    ),
  );

/** Missing secrets report names only and never include lookup contents or provider diagnostics. */
export class SecretFailure extends Error {
  readonly code: "secret_missing" | "secret_configuration_failed";
  readonly names: ReadonlyArray<string>;
  constructor(
    code: "secret_missing" | "secret_configuration_failed",
    names: ReadonlyArray<string> = [],
  ) {
    super(
      code === "secret_missing"
        ? "One or more declared secrets are missing or empty."
        : "The operator secret configuration could not be read.",
    );
    this.code = code;
    this.names = names;
  }
}

/** Builds process-over-dotenv secret lookup at the owned worker integration edge. */
export const prepareSecretLookup = async (
  stateDirectory: string,
  environment: NodeJS.ProcessEnv,
) => {
  let contents: string;
  try {
    contents = await readFile(join(stateDirectory, ".env"), "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") contents = "";
    else throw new SecretFailure("secret_configuration_failed");
  }
  const dotenv = ConfigProvider.fromDotEnvContents(contents, { preserveEmptyStrings: true });
  const knownValues = Object.entries(environment)
    .filter(([name]) => name.startsWith("TACK_"))
    .flatMap(([, value]) => (value === undefined || value.length === 0 ? [] : [value]));
  return {
    knownValues,
    lookup: async (names: ReadonlyArray<string>) => {
      const secrets: Record<string, string> = {};
      const missing: string[] = [];
      for (const name of names) {
        if (/^[A-Z][A-Z0-9_]*$/.test(name) === false)
          throw new SecretFailure("secret_configuration_failed");
        const key = `TACK_${name}`;
        let value = environment[key];
        if (value === undefined) {
          try {
            value = Option.getOrUndefined(
              await Effect.runPromise(Config.String(key).pipe(Config.option).parse(dotenv)),
            );
          } catch {
            throw new SecretFailure("secret_configuration_failed");
          }
        }
        if (value === undefined || value.length === 0) missing.push(name);
        else {
          secrets[name] = value;
          knownValues.push(value);
        }
      }
      if (missing.length > 0) throw new SecretFailure("secret_missing", missing);
      return secrets;
    },
  };
};

/** Matches each secret value; the longest first, so one that starts with another is matched whole. */
const secretPattern = (values: ReadonlyArray<string>) =>
  values.length === 0
    ? /(?!)/g
    : new RegExp(
        [...values]
          .sort((left, right) => right.length - left.length)
          .map(literalPattern)
          .join("|"),
        "g",
      );

/**
 * Replaces the declared secret values in a text that arrives in chunks. `push` returns the text
 * that is safe to show: it holds back only an ending that may start a value, always shorter than
 * the longest value, until the next chunk or `end` settles it.
 */
export const scrubStream = (secrets: ReadonlyArray<string>) => {
  const values = secrets.filter((value) => value.length > 0);
  const pattern = secretPattern(values);
  const longest = Math.max(0, ...values.map((value) => value.length));
  const scrubbed = (text: string) => text.replace(pattern, "<redacted>");
  /** Where, from an index on, the text ends with the start of a value; its length when it does not. */
  const openEnding = (text: string, from: number) => {
    for (let index = Math.max(from, text.length - longest + 1); index < text.length; index += 1) {
      const ending = text.slice(index);
      if (values.some((value) => value.length > ending.length && value.startsWith(ending)))
        return index;
    }
    return text.length;
  };
  let held = "";
  return {
    push: (chunk: string): string => {
      const text = held + chunk;
      let open = openEnding(text, 0);
      // An ending that overlaps a complete value is part of that value, not the start of another.
      for (const match of text.matchAll(pattern)) {
        const end = match.index + match[0].length;
        if (match.index < open && end > open) open = openEnding(text, end);
      }
      held = text.slice(open);
      return scrubbed(text.slice(0, open));
    },
    end: (): string => {
      const rest = scrubbed(held);
      held = "";
      return rest;
    },
  };
};

/** Replaces every declared secret value in a text with `<redacted>`. */
export const scrubSecrets = (text: string, secrets: ReadonlyArray<string>): string => {
  const stream = scrubStream(secrets);
  return stream.push(text) + stream.end();
};

/** Redacts only diagnostics owned by Tack, retaining intentional script data separately. */
export const redactDiagnostic = (text: string, values: ReadonlyArray<string>) =>
  values
    .reduce(
      (result, value) => (value.length === 0 ? result : result.split(value).join("[REDACTED]")),
      text,
    )
    .slice(0, 65536);

/** Bounds and redacts JSON diagnostics without truncating an encoded document mid-token. */
export const redactOwnedJson = (
  value: import("effect").Schema.Json,
  values: ReadonlyArray<string>,
  depth = 0,
): import("effect").Schema.Json => {
  if (typeof value === "string") return redactDiagnostic(value, values).slice(0, 8192);
  if (value === null || typeof value !== "object") return value;
  if (depth > 8) return "[TRUNCATED]";
  if (Array.isArray(value))
    return value.slice(0, 64).map((item) => redactOwnedJson(item, values, depth + 1));
  return Object.fromEntries(
    Object.entries(value)
      .slice(0, 64)
      .map(([key, item]) => [key, redactOwnedJson(item, values, depth + 1)]),
  );
};
