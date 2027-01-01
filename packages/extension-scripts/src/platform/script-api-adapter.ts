import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import picomatch from "picomatch";
import { Cause, Effect, Exit, Schema } from "effect";
import { describeError } from "./error-report.ts";
import { ScriptError, type ScriptProgram } from "./script-run.ts";
import { secretScrubber } from "./secrets.ts";
import type { ShellCommand, ShellService } from "./shell.ts";
import { expectedArgumentValue, recognizeScript } from "@tackup/core/script-api";
import {
  globOptions,
  ScriptDeclarationsSchema,
  type ScriptDeclarations,
} from "@tackup/definitions";
import type {
  ArgSpec,
  Exec,
  ExecResult,
  Files,
  Log,
  RecognizedScriptOptions,
} from "@tackup/core/script-api";

/** Arguments after validation, or every problem with them. */
export type ParsedArguments =
  | { readonly ok: true; readonly args: Readonly<Record<string, unknown>> }
  | { readonly ok: false; readonly problems: ReadonlyArray<string> };

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && Array.isArray(value) === false;

const describeArgument = (name: string, spec: ArgSpec) =>
  `--${name} (${spec.type}${spec.multiple === true ? " list" : ""}${spec.description === undefined ? "" : `: ${spec.description}`})`;

/**
 * The problem with one supplied value of an argument, if it has one. `defineScript` holds each
 * default to the same rule, so a value the run fills in fits too.
 */
const valueProblem = (name: string, spec: ArgSpec, value: unknown): string | undefined => {
  const expected = expectedArgumentValue(spec, value);
  return expected === undefined
    ? undefined
    : `--${name} must be ${expected}, got ${JSON.stringify(value)}.`;
};

/** Every problem with one declared argument's supplied value; a missing one may take its default. */
const argumentProblems = (name: string, spec: ArgSpec, value: unknown): ReadonlyArray<string> => {
  if (value === undefined)
    return spec.default !== undefined || spec.optional === true
      ? []
      : [`Missing ${describeArgument(name, spec)}.`];
  if (spec.multiple === true)
    return Array.isArray(value)
      ? value.flatMap((item: unknown) => valueProblem(name, spec, item) ?? [])
      : [`--${name} takes a list, got ${JSON.stringify(value)}.`];
  return [valueProblem(name, spec, value) ?? []].flat();
};

/**
 * Validates a run's JSON input against a script's argument declarations, listing every problem with
 * the argument help, and fills in defaults.
 */
export const parseArguments = (
  specs: Readonly<Record<string, ArgSpec>>,
  input: unknown,
): ParsedArguments => {
  const names = Object.keys(specs);
  if (isRecord(input) === false)
    return { ok: false, problems: ['Pass arguments as a JSON object, such as {"name": "Ada"}.'] };
  const problems = [
    ...Object.keys(input).flatMap((key) =>
      key in specs
        ? []
        : [
            names.length === 0
              ? `Unknown argument --${key}. This script takes no arguments.`
              : `Unknown argument --${key}. Arguments: ${names.map((name) => `--${name}`).join(", ")}.`,
          ],
    ),
    ...Object.entries(specs).flatMap(([name, spec]) => argumentProblems(name, spec, input[name])),
  ];
  return problems.length > 0
    ? { ok: false, problems }
    : {
        ok: true,
        args: Object.fromEntries(
          Object.entries(specs).flatMap(([name, spec]) => {
            const value = input[name] ?? spec.default;
            return value === undefined ? [] : [[name, value]];
          }),
        ),
      };
};

/** The kebab-case spelling of an argument name, which the command line also accepts. */
const kebab = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

/**
 * The input object that command-line words after `--` spell, with every problem in the words
 * themselves; the declarations check then judges the input.
 */
export const inputFromWords = (
  specs: Readonly<Record<string, ArgSpec>>,
  words: ReadonlyArray<string>,
): {
  readonly input: Readonly<Record<string, unknown>>;
  readonly problems: ReadonlyArray<string>;
} => {
  const named = (key: string) =>
    Object.keys(specs).find((name) => name === key || kebab(name) === key);
  const input: Record<string, unknown> = {};
  const problems: Array<string> = [];
  const supply = (name: string, spec: ArgSpec, value: unknown) => {
    const previous = input[name];
    if (spec.multiple === true)
      input[name] = Array.isArray(previous) ? [...previous, value] : [value];
    else if (name in input) problems.push(`--${name} was given more than once.`);
    else input[name] = value;
  };
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index] ?? "";
    const flag = /^--([^=]+)(?:=(.*))?$/s.exec(word);
    if (flag === null) {
      problems.push(`Unexpected "${word}". Pass each argument as --name value.`);
      continue;
    }
    const key = flag[1] ?? "";
    const inline = flag[2];
    const name = named(key);
    const spec = name === undefined ? undefined : specs[name];
    const next = words[index + 1];
    const following = next === undefined || next.startsWith("--") ? undefined : next;
    if (name === undefined || spec === undefined) {
      const negated = key.startsWith("no-") ? named(key.slice(3)) : undefined;
      const negatedSpec = negated === undefined ? undefined : specs[negated];
      if (negated !== undefined && negatedSpec?.type === "boolean" && inline === undefined)
        supply(negated, negatedSpec, false);
      else {
        // An unknown name keeps its value for the declarations check, which names the argument.
        input[key] = inline ?? following ?? true;
        if (inline === undefined && following !== undefined) index += 1;
      }
      continue;
    }
    if (spec.type === "boolean") {
      if (inline === undefined || inline === "true" || inline === "false")
        supply(name, spec, inline !== "false");
      else problems.push(`--${name} is a boolean: pass --${name} or --no-${name}.`);
      continue;
    }
    const text = inline ?? following;
    if (inline === undefined && following !== undefined) index += 1;
    if (text === undefined) problems.push(`--${name} needs a ${spec.type} value.`);
    // A word that is no number stays text, and the declarations check names its type.
    else if (spec.type === "number" && text.trim() !== "" && Number.isFinite(Number(text)))
      supply(name, spec, Number(text));
    else supply(name, spec, text);
  }
  return { input, problems };
};

/** Why a returned value is not JSON data, naming the first offending path, if it is not. */
export const jsonProblem = (value: unknown, path = "result"): string | undefined => {
  if (value === null || typeof value === "string" || typeof value === "boolean") return undefined;
  if (typeof value === "number")
    return Number.isFinite(value) ? undefined : `${path} is ${value}; return JSON data.`;
  if (value instanceof Date) return `${path} is a Date (use .toISOString()); return JSON data.`;
  if (Array.isArray(value))
    return value.map((item, index) => jsonProblem(item, `${path}[${index}]`)).find(Boolean);
  if (isRecord(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value)))
    return Object.entries(value)
      .map(([key, item]) => jsonProblem(item, `${path}.${key}`))
      .find(Boolean);
  const kind = isRecord(value) ? (value.constructor?.name ?? "object") : typeof value;
  return `${path} is ${/^[aeiou]/i.test(kind) ? "an" : "a"} ${kind}; return JSON data.`;
};

/** Ends a run with an expected failure; `fail` throws it inside the author's function. */
class ExpectedFailure {
  readonly message: string;
  readonly details: unknown;
  constructor(message: string, details: unknown) {
    this.message = message;
    this.details = details;
  }
}

/** The files a glob selects under `cwd`, walking only below the pattern's literal prefix. */
const listFiles = async (cwd: string, pattern: string): Promise<ReadonlyArray<string>> => {
  const literal = pattern.split("/").findIndex((part) => /[*?[\]{}()!]/.test(part));
  const prefix =
    literal === -1 ? dirname(pattern) : pattern.split("/").slice(0, literal).join("/") || ".";
  const matches = picomatch(pattern, globOptions);
  const entries = await readdir(resolve(cwd, prefix), {
    recursive: true,
    withFileTypes: true,
  }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(cwd, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .filter((path) => matches(path))
    .sort();
};

/** File tools rooted at `cwd`; every call first checks that the run is still live. */
export const makeFiles = (cwd: string, signal: AbortSignal): Files => {
  const at = (path: string) => {
    signal.throwIfAborted();
    return isAbsolute(path) ? path : resolve(cwd, path);
  };
  const write = async (path: string, content: string) => {
    const target = at(path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content, { signal });
  };
  return {
    read: async (path) => readFile(at(path), { encoding: "utf8", signal }),
    readJson: async (path): Promise<unknown> =>
      JSON.parse(await readFile(at(path), { encoding: "utf8", signal })),
    write,
    writeJson: (path, value) => write(path, `${JSON.stringify(value, null, 2)}\n`),
    exists: async (path) =>
      stat(at(path)).then(
        () => true,
        () => false,
      ),
    list: async (pattern) => {
      signal.throwIfAborted();
      return listFiles(cwd, pattern);
    },
    remove: async (path) => rm(at(path), { recursive: true, force: true }),
  };
};

/** A command that exited non-zero where the author did not allow it. */
class ExecFailed extends Error {}

/**
 * Runs commands on the live Shell capability without a shell, throwing on a non-zero exit. The
 * error quotes the command or the start of its stderr, scrubbed before it is split, quoted or cut.
 */
export const makeExec =
  (
    execute: (command: ShellCommand) => Promise<ExecResult>,
    cwd: string,
    scrub: (text: string) => string,
  ): Exec =>
  async (command, args = [], options = {}) => {
    if (args.length === 0 && /\s/.test(command.trim())) {
      // Scrubbed before the split and the quoting, which would hide a secret from a later scrub.
      const [executable, ...words] = scrub(command).trim().split(/\s+/);
      throw new ExecFailed(
        `exec runs one executable without a shell. Write exec(${JSON.stringify(executable)}, ${JSON.stringify(words)}).`,
      );
    }
    const result = await execute({
      executable: command,
      args,
      cwd: options.cwd === undefined ? cwd : resolve(cwd, options.cwd),
      ...(options.env === undefined ? {} : { env: options.env }),
    });
    if (result.exitCode !== 0 && options.allowFailure !== true) {
      const reason = scrub(result.stderr).slice(0, 2000).trim();
      throw new ExecFailed(
        `${command} exited with ${result.exitCode}${reason === "" ? "." : `: ${reason}`}`,
      );
    }
    return { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode };
  };

/**
 * An object with each key scrubbed. A key that scrubbing makes equal to another one gets a number,
 * such as `<redacted>#2`, so every entry is kept; a key with nothing to scrub keeps its name.
 */
const scrubKeys = (
  item: Readonly<Record<string, unknown>>,
  scrub: (text: string) => string,
): Readonly<Record<string, unknown>> => {
  const taken = new Set(Object.keys(item).filter((key) => scrub(key) === key));
  const unique = (scrubbed: string, number = 1): string => {
    const name = number === 1 ? scrubbed : `${scrubbed}#${number}`;
    if (taken.has(name) === true) return unique(scrubbed, number + 1);
    taken.add(name);
    return name;
  };
  return Object.fromEntries(
    Object.entries(item).map(([key, field]) => {
      const scrubbed = scrub(key);
      return [scrubbed === key ? key : unique(scrubbed), field];
    }),
  );
};

/**
 * Decodes JSON text with `scrub` applied to each key and string in it. Scrubbing the text itself
 * would miss a secret that JSON escapes, such as one with a quote or a line break.
 */
const scrubJson = (encoded: string, scrub: (text: string) => string): Schema.Json =>
  Schema.decodeUnknownSync(Schema.Json)(
    JSON.parse(encoded, (_key, item: unknown) =>
      typeof item === "string" ? scrub(item) : isRecord(item) ? scrubKeys(item, scrub) : item,
    ),
  );

/** Formats the parts of one log call the way `console.log` would join them, without secrets. */
const logText = (parts: ReadonlyArray<unknown>, scrub: (text: string) => string) =>
  scrub(
    parts
      .map((part) => {
        if (typeof part === "string") return part;
        const encoded: string | undefined = JSON.stringify(part);
        return encoded === undefined ? "" : JSON.stringify(scrubJson(encoded, scrub));
      })
      .join(" "),
  );

/** Where a run happens: the run target it works in, and the source folder its script lives in. */
type RunPlace = { readonly cwd: string; readonly sourcePath: string };

/**
 * What the worker supplies to a run: the declared secrets' values, the live Shell, and the first
 * error the script lets escape while `run` is pending, which ends the run as its defect.
 */
type ScriptCapabilities = {
  readonly secrets: Readonly<Record<string, string>>;
  readonly shell: ShellService;
  readonly uncaught: Promise<unknown>;
};

/**
 * Runs the Shell commands of one run until its signal aborts. A command that the abort stops
 * rejects with the signal's reason, as a request given that signal does. One started after the
 * abort is stopped as it starts and keeps its own error: cleanup that needed it did not complete.
 */
const executeUntilAborted =
  (runExit: typeof Effect.runPromiseExit, shell: ShellService, signal: AbortSignal) =>
  async (command: ShellCommand): Promise<ExecResult> => {
    const startedLate = signal.aborted;
    const exit = await runExit(shell.execute(command), { signal });
    const stopped =
      startedLate === false && Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause);
    return Effect.runPromise(stopped === true ? Effect.fail(signal.reason) : exit);
  };

/**
 * Whether an error only says that the signal aborted: its reason, as `fetch` rejects with, or the
 * `AbortError` that Node's own modules wrap around that reason.
 */
const isAbortOf = (signal: AbortSignal, error: unknown): boolean =>
  error === signal.reason ||
  (error instanceof Error && error.name === "AbortError" && error.cause === signal.reason);

/** A script ready to run: the secrets it declares, and its program once they are supplied. */
export type AdaptedScript = {
  readonly secrets: ReadonlyArray<string>;
  readonly program: (capabilities: ScriptCapabilities) => ScriptProgram;
};

/**
 * Turns a script-API definition into one Effect program. The author's function gets plain values
 * and promises: the declared secrets as strings, `exec` over the live Shell, `fs`, `log`, `fail`,
 * and the run's cancellation signal. Every message that leaves the run has the secret values
 * replaced, and what the script throws is reported against its source folder.
 */
export const adaptScript = (
  options: RecognizedScriptOptions,
  args: unknown,
  { cwd, sourcePath }: RunPlace,
): AdaptedScript => {
  const names = options.secrets ?? [];
  const program = ({ secrets: supplied, shell, uncaught }: ScriptCapabilities) =>
    Effect.gen(function* () {
      const secrets: Readonly<Record<string, string>> = Object.fromEntries(
        names.flatMap((name) => {
          const value = supplied[name];
          return value === undefined ? [] : [[name, value]];
        }),
      );
      const scrub = secretScrubber(Object.values(secrets)).text;
      const defect = (error: unknown) => {
        const report = describeError(error, { sourcePath, scrub });
        return new ScriptError(report.message, report);
      };
      const context = yield* Effect.context();
      const runSync = Effect.runSyncWith(context);
      const write =
        (level: typeof Effect.logInfo) =>
        (...parts: ReadonlyArray<unknown>) =>
          runSync(level(logText(parts, scrub)));
      const log: Log = Object.assign(write(Effect.logInfo), {
        debug: write(Effect.logDebug),
        info: write(Effect.logInfo),
        warn: write(Effect.logWarning),
        error: write(Effect.logError),
      });
      const settle = (signal: AbortSignal) =>
        Promise.resolve()
          .then(() =>
            options.run({
              // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `parseArguments` validated these values against the same declarations.
              args: args as never,
              secrets,
              log,
              fs: makeFiles(cwd, signal),
              exec: makeExec(
                executeUntilAborted(Effect.runPromiseExitWith(context), shell, signal),
                cwd,
                scrub,
              ),
              cwd,
              signal,
              fail: (message, details) => {
                throw new ExpectedFailure(message, details ?? null);
              },
            }),
          )
          .then(
            (value: unknown) => ({ ok: true as const, value: value === undefined ? null : value }),
            (error: unknown) => ({ ok: false as const, error }),
          );
      // A cancelled run aborts the signal; closing the run's scope then waits for the script to
      // settle, so its own `finally` cleanup completes before the run reports its finalization. An
      // error that cleanup raises, other than the abort itself, is a cleanup failure.
      const controller = new AbortController();
      let finished = false;
      const settled = yield* Effect.acquireRelease(
        Effect.sync(() =>
          settle(controller.signal).then((result) => {
            finished = true;
            return result;
          }),
        ),
        (running) => {
          if (finished === true) return Effect.void;
          controller.abort(new DOMException("The run was cancelled.", "AbortError"));
          return Effect.flatMap(
            Effect.promise(() => running),
            (result) =>
              result.ok === false && isAbortOf(controller.signal, result.error) === false
                ? Effect.die(defect(result.error))
                : Effect.void,
          );
        },
      );
      // An error that escapes `run` ends the run as if `run` threw it; closing the scope then
      // aborts the signal and waits for `run` to settle.
      const outcome = yield* Effect.promise(() =>
        Promise.race([settled, uncaught.then((error) => ({ ok: false as const, error }))]),
      );
      if (outcome.ok === true) {
        const problem = jsonProblem(outcome.value);
        if (problem !== undefined) return yield* Effect.die(new ScriptError(scrub(problem)));
        return scrubJson(JSON.stringify(outcome.value), scrub);
      }
      if (outcome.error instanceof ExpectedFailure)
        return yield* Effect.fail({
          message: scrub(outcome.error.message),
          details: scrubJson(JSON.stringify(outcome.error.details) ?? "null", scrub),
        });
      return yield* Effect.die(defect(outcome.error));
    });
  return { secrets: names, program };
};

/** Why a module's default export cannot run, with the code and message the run reports. */
export type ScriptRefusal = {
  readonly ok: false;
  readonly code: "invalid_definition" | "invalid_args";
  readonly message: string;
};

/** Why a default export that `defineScript` did not return is no script. */
const refusal: ScriptRefusal = {
  ok: false,
  code: "invalid_definition",
  message:
    'The script\'s default export is not a script. Export default defineScript({ run: async (context) => { ... } }), imported from "@tackup/cli".',
};

/** What a script module's default export declares, or why it is no script. */
export const declarationsOf = (
  exported: unknown,
): { readonly ok: true; readonly declarations: ScriptDeclarations } | ScriptRefusal => {
  const options = recognizeScript(exported);
  return options === undefined
    ? refusal
    : {
        ok: true,
        declarations: Schema.decodeUnknownSync(ScriptDeclarationsSchema)({
          args: options.args ?? {},
          secrets: options.secrets ?? [],
        }),
      };
};

/**
 * Turns a script module's default export and the run's input, or its command-line words when the
 * run has them, into a runnable definition, or says why it cannot run: anything that
 * `defineScript` did not return is no script, and arguments are checked against the declarations
 * first.
 */
export const prepareScript = (
  exported: unknown,
  input: unknown,
  place: RunPlace,
  words?: ReadonlyArray<string>,
): { readonly ok: true; readonly script: AdaptedScript } | ScriptRefusal => {
  const options = recognizeScript(exported);
  if (options === undefined) return refusal;
  const specs = options.args ?? {};
  const spelled = words === undefined ? { input, problems: [] } : inputFromWords(specs, words);
  const parsed = parseArguments(specs, spelled.input);
  const problems = [...spelled.problems, ...(parsed.ok === true ? [] : parsed.problems)];
  return parsed.ok === true && problems.length === 0
    ? { ok: true, script: adaptScript(options, parsed.args, place) }
    : { ok: false, code: "invalid_args", message: problems.join("\n") };
};
