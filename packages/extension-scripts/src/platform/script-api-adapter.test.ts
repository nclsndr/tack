import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import {
  defineScript,
  recognizeScript,
  type ArgSpec,
  type ScriptContext,
} from "@tackup/core/script-api";
import { testFolder } from "@tackup/test-kit/folders";
import {
  adaptScript,
  jsonProblem,
  makeExec,
  makeFiles,
  declarationsOf,
  inputFromWords,
  parseArguments,
  prepareScript,
} from "./script-api-adapter.ts";
import { runProgram } from "./script-run.ts";
import { secretScrubber } from "./secrets.ts";
import { makeLiveShell, type ShellCommand, type ShellService } from "./shell.ts";

/** What `run` gets, whatever the script declares. */
type AnyContext = ScriptContext<Record<string, ArgSpec>, string>;

describe("argument parsing", () => {
  const specs: Record<string, ArgSpec> = {
    name: { type: "string" },
    times: { type: "number", default: 1 },
    labels: { type: "string", multiple: true, optional: true },
    shout: { type: "boolean", optional: true },
  };

  it("fills defaults and keeps optional arguments absent", () => {
    expect(parseArguments(specs, { name: "Ada", labels: ["a", "b"] })).toEqual({
      ok: true,
      args: { name: "Ada", times: 1, labels: ["a", "b"] },
    });
  });

  it("lists every problem, including list and finite-number checks", () => {
    expect(parseArguments(specs, { labels: "a", times: Infinity, shout: 1 })).toEqual({
      ok: false,
      problems: [
        "Missing --name (string).",
        "--times must be a number, got null.",
        '--labels takes a list, got "a".',
        "--shout must be a boolean, got 1.",
      ],
    });
    expect(
      parseArguments({ labels: specs["labels"] ?? { type: "string" } }, { labels: [1] }),
    ).toEqual({ ok: false, problems: ["--labels must be a string, got 1."] });
  });

  it("accepts a listed choice and names the arguments when one is unknown", () => {
    const tone: Record<string, ArgSpec> = { tone: { type: "string", choices: ["warm", "dry"] } };

    expect(parseArguments(tone, { tone: "dry" })).toEqual({ ok: true, args: { tone: "dry" } });
    expect(
      parseArguments(
        { tags: { type: "string", multiple: true, description: "Labels to add" } },
        {},
      ),
    ).toEqual({ ok: false, problems: ["Missing --tags (string list: Labels to add)."] });
    expect(parseArguments(tone, { tone: "loud" })).toEqual({
      ok: false,
      problems: ['--tone must be one of warm, dry, got "loud".'],
    });
    expect(parseArguments(tone, { tone: "dry", colour: "red" })).toEqual({
      ok: false,
      problems: ["Unknown argument --colour. Arguments: --tone."],
    });
  });

  it("refuses input that is not an object, and arguments a script without any does not take", () => {
    expect(parseArguments(specs, [])).toEqual({
      ok: false,
      problems: ['Pass arguments as a JSON object, such as {"name": "Ada"}.'],
    });
    expect(parseArguments({}, { extra: true })).toEqual({
      ok: false,
      problems: ["Unknown argument --extra. This script takes no arguments."],
    });
  });
});

describe("result checks", () => {
  it("accepts JSON data and names the first value that is not", () => {
    expect(
      jsonProblem({ list: [1, "a", true, null], nested: Object.create(null) }),
    ).toBeUndefined();
    expect(jsonProblem({ when: new Date(0) })).toBe(
      "result.when is a Date (use .toISOString()); return JSON data.",
    );
    expect(jsonProblem([1, Number.NaN])).toBe("result[1] is NaN; return JSON data.");
    expect(jsonProblem({ items: new Map() })).toBe("result.items is a Map; return JSON data.");
    expect(jsonProblem(() => 1)).toBe("result is a function; return JSON data.");
    expect(jsonProblem({ value: undefined })).toBe(
      "result.value is an undefined; return JSON data.",
    );
  });
});

describe("file tools", () => {
  it("writes with parent directories, reads back, lists by glob and removes", async () => {
    const cwd = await testFolder();
    const files = makeFiles(cwd, new AbortController().signal);

    await files.writeJson("reports/one.json", { one: 1 });
    await files.write(join(cwd, "reports/nested/two.txt"), "two");

    expect(await files.readJson("reports/one.json")).toEqual({ one: 1 });
    expect(await files.read("reports/nested/two.txt")).toBe("two");
    expect(await files.exists("reports/one.json")).toBe(true);
    expect(await files.list("reports/**/*")).toEqual([
      "reports/nested/two.txt",
      "reports/one.json",
    ]);
    expect(await files.list("reports/one.json")).toEqual(["reports/one.json"]);
    expect(await files.list("missing/*.json")).toEqual([]);
    await files.remove("reports");
    expect(await files.exists("reports/one.json")).toBe(false);
  });

  it("lists by a bracket that negates with !, and only files a pattern matches itself", async () => {
    const files = makeFiles(
      await testFolder({ "out/apple.txt": "a", "out/bear.txt": "b" }),
      new AbortController().signal,
    );

    expect(await files.list("out/[!a]*")).toEqual(["out/bear.txt"]);
    expect(await files.list("out")).toEqual([]);
  });

  it("refuses every call once the run is cancelled", async () => {
    const controller = new AbortController();
    const files = makeFiles(await testFolder(), controller.signal);
    controller.abort();

    await expect(files.read("any")).rejects.toThrow();
    await expect(files.list("*")).rejects.toThrow();
  });
});

describe("exec", () => {
  const recorded: ShellCommand[] = [];
  const exec = makeExec(
    async (command) => {
      recorded.push(command);
      return command.executable === "false"
        ? { stdout: "", stderr: "", exitCode: 1 }
        : { stdout: "out\n", stderr: "warn\n", exitCode: command.executable === "fail" ? 2 : 0 };
    },
    "/work",
    (text) => text,
  );

  it("runs one executable from the script's directory, or a directory relative to it", async () => {
    expect(await exec("git", ["status"], { cwd: "repo", env: { A: "1" } })).toEqual({
      stdout: "out\n",
      stderr: "warn\n",
      exitCode: 0,
    });
    await exec("ls");
    expect(recorded).toEqual([
      { executable: "git", args: ["status"], cwd: "/work/repo", env: { A: "1" } },
      { executable: "ls", args: [], cwd: "/work" },
    ]);
  });

  it("throws on a non-zero exit unless allowed, and explains a shell-style command line", async () => {
    await expect(exec("fail")).rejects.toThrow("fail exited with 2: warn");
    await expect(exec("false")).rejects.toThrow("false exited with 1.");
    expect(await exec("fail", [], { allowFailure: true })).toMatchObject({ exitCode: 2 });
    await expect(exec("git status")).rejects.toThrow(
      'exec runs one executable without a shell. Write exec("git", ["status"]).',
    );
  });

  it("hides a secret in the error it throws before cutting it, never in the output it returns", async () => {
    const stderr = `${"x".repeat(1995)}s3cret`;
    const failing = makeExec(
      async () => ({ stdout: "s3cret", stderr, exitCode: 1 }),
      "/work",
      (text) => text.replaceAll("s3cret", "<redacted>"),
    );

    await expect(failing("deploy")).rejects.toThrow(
      new Error(`deploy exited with 1: ${"x".repeat(1995)}<reda`),
    );
    // The Shell keeps 1 MiB of stderr, which can end inside a secret: blank text must not pull it in.
    const cut = makeExec(
      async () => ({ stdout: "", stderr: `${" ".repeat(2000)}s3c`, exitCode: 1 }),
      "/work",
      (text) => text,
    );
    await expect(cut("deploy")).rejects.toThrow(new Error("deploy exited with 1."));
    expect(await failing("deploy", [], { allowFailure: true })).toEqual({
      stdout: "s3cret",
      stderr,
      exitCode: 1,
    });
  });
});

describe("the adapted script's program", () => {
  const shell: ShellService = {
    execute: (command) =>
      Effect.succeed({ stdout: `${command.executable} ran`, stderr: "", exitCode: 0 }),
  };
  const adapted = (options: Parameters<typeof defineScript>[0], args: unknown = {}, cwd = "/") => {
    const recognized = recognizeScript(defineScript(options));
    if (recognized === undefined) throw new Error("The definition was not recognized.");
    return adaptScript(recognized, args, { cwd, sourcePath: cwd });
  };
  const run = async (
    script: ReturnType<typeof adaptScript>,
    signal = new AbortController().signal,
    uncaught = new Promise<unknown>(() => undefined),
    { token = "s3cret", other = "0ther", execute = shell.execute } = {},
  ) => {
    const logs: string[] = [];
    const outcome = await runProgram(
      script.program({
        secrets: { API_TOKEN: token, OTHER: other, UNDECLARED: "kept out" },
        shell: { execute },
        uncaught,
      }),
      { signal, onLog: (content) => logs.push(content) },
    );
    return { outcome, logs };
  };

  it("gives the script its arguments, secrets, log and exec, and scrubs the result", async () => {
    const { outcome, logs } = await run(
      adapted(
        {
          args: { name: { type: "string" } },
          secrets: ["API_TOKEN"],
          run: async ({ args, secrets, log, exec, cwd }) => {
            log("token", secrets["API_TOKEN"], { cwd });
            log.debug("debug");
            log.warn("warn");
            log.error("error");
            return {
              name: args["name"],
              ran: (await exec("echo")).stdout,
              token: secrets["API_TOKEN"],
              secrets: Object.keys(secrets),
            };
          },
        },
        { name: "Ada" },
        "/project",
      ),
    );

    expect(outcome.primary).toMatchObject({
      code: "success",
      encoded: { name: "Ada", ran: "echo ran", token: "<redacted>", secrets: ["API_TOKEN"] },
    });
    expect(logs).toContain('token <redacted> {"cwd":"/project"}');
    expect(logs).toEqual(expect.arrayContaining(["warn", "error"]));
  });

  it.each([
    ["quotes and line breaks", 'pa"ss\\word\nnext', "42"],
    ["words with a space", "pass word", "42"],
    // A log line is masked as text, its numbers included; a result keeps its numbers.
    ["only digits", "42", "<redacted>"],
  ])("scrubs a secret of %s from JSON values and the exec usage error", async (_, token, count) => {
    const values = (secret = "") => ({ [secret]: [{ token: `Bearer ${secret}` }], count: 42 });
    const hidden = { "<redacted>": [{ token: "Bearer <redacted>" }], count: 42 };
    const runWith = (options: Parameters<typeof defineScript>[0]) =>
      run(adapted({ secrets: ["API_TOKEN"], ...options }), undefined, undefined, { token });

    const returned = await runWith({
      run: ({ secrets, log }) => {
        log("sent", values(secrets["API_TOKEN"]), undefined);
        return values(secrets["API_TOKEN"]);
      },
    });
    const refused = await runWith({
      run: ({ secrets }) => ({ [secrets["API_TOKEN"] ?? ""]: new Date(0) }),
    });
    const misused = await runWith({
      run: ({ secrets, exec }) => exec(`deploy --token=${secrets["API_TOKEN"]}`),
    });
    const failed = await runWith({
      run: ({ secrets, fail }) => fail("Refused.", values(secrets["API_TOKEN"])),
    });

    expect(returned.outcome.primary).toMatchObject({ code: "success", encoded: hidden });
    expect(failed.outcome.primary).toMatchObject({
      code: "expected_failure",
      encoded: { message: "Refused.", details: hidden },
    });
    expect(refused.outcome.primary).toMatchObject({
      message: "result.<redacted> is a Date (use .toISOString()); return JSON data.",
    });
    expect(misused.outcome.primary).toMatchObject({
      message:
        'exec runs one executable without a shell. Write exec("deploy", ["--token=<redacted>"]).',
    });
    expect(returned.logs).toEqual([
      `sent {"<redacted>":[{"token":"Bearer <redacted>"}],"count":${count}} `,
    ]);
  });

  it("keeps every entry of an object whose keys scrub to the same text, when logged or returned", async () => {
    // Two secrets as keys, the second also inside a longer key, beside a key that needs no scrub.
    const script = adapted({
      secrets: ["API_TOKEN", "OTHER"],
      run: ({ secrets: { API_TOKEN = "", OTHER = "" }, log }) => {
        const value = {
          [API_TOKEN]: "one",
          [OTHER]: "two",
          "<redacted>#2": "three",
          [`${OTHER}!`]: 4,
        };
        log("keys", value);
        return value;
      },
    });
    const { outcome, logs } = await run(script, undefined, undefined, { other: "k3y" });
    const kept = {
      "<redacted>": "one",
      "<redacted>#3": "two",
      "<redacted>#2": "three",
      "<redacted>!": 4,
    };

    expect(outcome.primary).toMatchObject({ code: "success", encoded: kept });
    expect(logs).toEqual([`keys ${JSON.stringify(kept)}`]);
  });

  it("scrubs the stderr that a failed exec quotes before cutting it", async () => {
    const stderr = `${"x".repeat(1995)}s3cret`;
    const { outcome } = await run(
      adapted({ secrets: ["API_TOKEN"], run: ({ exec }) => exec("deploy") }),
      undefined,
      undefined,
      { execute: () => Effect.succeed({ stdout: "", stderr, exitCode: 1 }) },
    );

    expect(outcome.primary).toMatchObject({
      message: `deploy exited with 1: ${"x".repeat(1995)}<reda`,
    });
  });

  it("turns fail(), a throw, a non-Error throw and a non-JSON result into readable outcomes", async () => {
    const failed = await run(adapted({ run: ({ fail }) => fail("No data.", { checked: 3 }) }));
    const bare = await run(adapted({ run: ({ fail }) => fail("No data.") }));
    const thrown = await run(
      adapted({
        secrets: ["API_TOKEN"],
        run: ({ secrets }) => {
          throw new Error(`refused ${secrets["API_TOKEN"]}`);
        },
      }),
    );
    const odd = await run(
      adapted({
        run: () => {
          // oxlint-disable-next-line typescript/only-throw-error -- Scripts may throw anything.
          throw 42;
        },
      }),
    );
    const date = await run(adapted({ run: () => new Date(0) }));
    const nothing = await run(adapted({ run: () => undefined }));

    expect(failed.outcome.primary).toMatchObject({
      code: "expected_failure",
      encoded: { message: "No data.", details: { checked: 3 } },
    });
    expect(bare.outcome.primary).toMatchObject({ encoded: { details: null } });
    expect(thrown.outcome.primary).toMatchObject({
      code: "executed_defect",
      message: "refused <redacted>",
      error: { name: "Error", message: "refused <redacted>" },
    });
    expect(odd.outcome.primary).toMatchObject({
      message:
        "The script threw 42, not an Error. Throw an Error, or call fail(message, details) to return data.",
      error: { name: "number" },
    });
    expect(date.outcome.primary).toMatchObject({
      message: "result is a Date (use .toISOString()); return JSON data.",
    });
    expect(nothing.outcome.primary).toMatchObject({ code: "success", encoded: null });
  });

  it("waits for the script's own cleanup when the run is cancelled", async () => {
    const controller = new AbortController();
    const started = Promise.withResolvers<void>();
    let cleaned = false;
    const pending = run(
      adapted({
        run: async ({ signal }) => {
          try {
            started.resolve();
            await new Promise((_, reject) => {
              signal.addEventListener("abort", () => reject(signal.reason));
            });
          } finally {
            await new Promise((resolve) => setTimeout(resolve, 20));
            cleaned = true;
          }
        },
      }),
      controller.signal,
    );
    await started.promise;
    controller.abort();
    const { outcome } = await pending;

    expect(cleaned).toBe(true);
    expect(outcome.primary).toMatchObject({ code: "interrupted" });
  });

  it("ends the run with an error that escapes run as its defect, once run settled", async () => {
    const started = Promise.withResolvers<void>();
    const uncaught = Promise.withResolvers<unknown>();
    let cleaned = false;
    const pending = run(
      adapted({
        secrets: ["API_TOKEN"],
        run: async ({ signal }) => {
          try {
            started.resolve();
            await new Promise((resolve) => {
              signal.addEventListener("abort", resolve);
            });
          } finally {
            cleaned = true;
          }
        },
      }),
      new AbortController().signal,
      uncaught.promise,
    );
    await started.promise;
    uncaught.resolve(new Error("Channel #deploys refused s3cret."));
    const { outcome } = await pending;

    expect(cleaned).toBe(true);
    expect(outcome).toMatchObject({
      code: "executed_defect",
      primary: { message: "Channel #deploys refused <redacted>." },
      finalization: { status: "complete" },
    });
  });

  it("reports an error that cleanup raises after cancellation as a cleanup failure", async () => {
    const controller = new AbortController();
    const started = Promise.withResolvers<void>();
    const pending = run(
      adapted({
        run: async ({ signal }) => {
          try {
            started.resolve();
            await new Promise((_, reject) => {
              signal.addEventListener("abort", () => reject(signal.reason));
            });
          } finally {
            // oxlint-disable-next-line no-unsafe-finally -- The fixture models a cleanup that fails.
            throw new Error("cleanup canary");
          }
        },
      }),
      controller.signal,
    );
    await started.promise;
    controller.abort();
    const { outcome } = await pending;

    expect(outcome).toMatchObject({
      code: "cleanup_failed",
      primary: { code: "interrupted" },
      finalization: { status: "failed" },
    });
  });

  /** The outcome of a run cancelled once its script is at work, where no `exec` ends by itself. */
  const cancelledDuring = async (
    work: (context: AnyContext, atWork: () => void) => Promise<unknown>,
  ) => {
    const controller = new AbortController();
    const started = Promise.withResolvers<void>();
    const pending = run(
      adapted({ run: (context) => work(context, started.resolve) }),
      controller.signal,
      undefined,
      { execute: () => Effect.andThen(Effect.sync(started.resolve), Effect.never) },
    );
    await started.promise;
    controller.abort();
    return (await pending).outcome;
  };

  it.each<[string, Parameters<typeof cancelledDuring>[0]]>([
    ["an exec", ({ exec }) => exec("sleep", ["30"])],
    [
      "a call whose error wraps the signal's reason",
      ({ signal }, atWork) => {
        atWork();
        return sleep(30_000, undefined, { signal });
      },
    ],
  ])("reports %s that the cancellation stopped as an interruption", async (_name, work) => {
    expect(await cancelledDuring(work)).toMatchObject({
      code: "interrupted",
      primary: { code: "interrupted" },
      finalization: { status: "complete" },
    });
  });

  it.each<[string, (context: AnyContext) => Promise<unknown>]>([
    ["throws", () => Promise.reject(new Error("cleanup canary"))],
    [
      "throws an AbortError of its own",
      () => Promise.reject(new DOMException("own", "AbortError")),
    ],
    [
      "throws an error of its own caused by the abort",
      ({ signal }) => Promise.reject(new Error("own", { cause: signal.reason })),
    ],
    ["starts another exec", ({ exec }) => exec("docker", ["rm", "app"])],
  ])("reports a cleanup failure when finally %s after a stopped exec", async (_name, cleanup) => {
    const outcome = await cancelledDuring(async (context) => {
      try {
        await context.exec("sleep", ["30"]);
      } finally {
        await cleanup(context);
      }
    });

    expect(outcome).toMatchObject({
      code: "cleanup_failed",
      primary: { code: "interrupted" },
      finalization: { status: "failed" },
    });
  });

  it("gives the script the Shell's own error when an exec fails by itself", async () => {
    const live = makeLiveShell({
      cwd: await testFolder(),
      environment: {},
      scrubber: secretScrubber([]),
      onOutput: () => undefined,
      onStart: () => undefined,
      onEnd: () => undefined,
    });
    const { outcome } = await run(
      adapted({ run: ({ exec }) => exec("/missing/command") }),
      undefined,
      undefined,
      { execute: live.execute },
    );

    expect(outcome).toMatchObject({
      code: "executed_defect",
      primary: { message: "The command could not be started." },
    });
  });

  it("keeps what the Shell logs in the run's logs", async () => {
    const { logs } = await run(adapted({ run: ({ exec }) => exec("echo") }), undefined, undefined, {
      execute: (command) => Effect.andThen(Effect.logInfo("Shell canary"), shell.execute(command)),
    });

    expect(logs).toEqual(["Shell canary"]);
  });

  it("writes files relative to the run's directory", async () => {
    const cwd = await testFolder();
    await run(adapted({ run: ({ fs }) => fs.write("note.txt", "kept") }, {}, cwd));

    expect(await readFile(join(cwd, "note.txt"), "utf8")).toBe("kept");
  });
});

describe("preparing a module's default export", () => {
  it("adapts a defineScript definition once its arguments check out", () => {
    const script = defineScript({ args: { name: { type: "string" } }, run: () => null });

    expect(prepareScript(script, { name: "Ada" }, { cwd: "/", sourcePath: "/" })).toMatchObject({
      ok: true,
    });
    expect(prepareScript(script, {}, { cwd: "/", sourcePath: "/" })).toEqual({
      ok: false,
      code: "invalid_args",
      message: "Missing --name (string).",
    });
  });

  it("refuses an Effect contract definition and anything else that defineScript did not return", () => {
    const contract = { contract: 1, secrets: [], services: [], run: () => Effect.succeed("done") };

    expect(prepareScript(contract, {}, { cwd: "/", sourcePath: "/" })).toMatchObject({
      ok: false,
      code: "invalid_definition",
      message: expect.stringContaining("defineScript({ run: async (context) => { ... } })"),
    });
    expect(prepareScript({ run: () => null }, {}, { cwd: "/", sourcePath: "/" })).toMatchObject({
      ok: false,
      code: "invalid_definition",
    });
  });
});

describe("arguments from command-line words", () => {
  const specs = {
    repo: { type: "string" },
    limit: { type: "number", default: 20 },
    dryRun: { type: "boolean", optional: true },
    labels: { type: "string", multiple: true, optional: true },
  } as const;
  const run = (words: ReadonlyArray<string>) =>
    prepareScript(
      defineScript({ args: specs, run: () => null }),
      {},
      { cwd: "/", sourcePath: "/" },
      words,
    );

  it("reads values, inline values, kebab and negated booleans and repeated lists", () => {
    expect(
      inputFromWords(specs, [
        "--repo",
        "a/b",
        "--limit=5",
        "--dry-run",
        "--labels",
        "x",
        "--labels=y",
      ]),
    ).toEqual({
      input: { repo: "a/b", limit: 5, dryRun: true, labels: ["x", "y"] },
      problems: [],
    });
    expect(inputFromWords(specs, ["--no-dryRun", "--dryRun=false"]).input).toEqual({
      dryRun: false,
    });
    expect(run(["--repo", "a/b"])).toMatchObject({ ok: true });
  });

  it("lists every problem with the words and the declarations at once", () => {
    expect(
      run([
        "stray",
        "--repo",
        "--limit",
        "many",
        "--dry-run=maybe",
        "--color",
        "red",
        "--limit",
        "3",
      ]),
    ).toEqual({
      ok: false,
      code: "invalid_args",
      message: [
        'Unexpected "stray". Pass each argument as --name value.',
        "--repo needs a string value.",
        "--dryRun is a boolean: pass --dryRun or --no-dryRun.",
        "--limit was given more than once.",
        "Unknown argument --color. Arguments: --repo, --limit, --dryRun, --labels.",
        "Missing --repo (string).",
        '--limit must be a number, got "many".',
      ].join("\n"),
    });
  });
});

describe("what a script declares", () => {
  it("reads the arguments and secrets, defaulting both to none, or refuses what is no script", () => {
    expect(
      declarationsOf(
        defineScript({
          args: { name: { type: "string", description: "Who" } },
          secrets: ["TOKEN"],
          run: () => null,
        }),
      ),
    ).toEqual({
      ok: true,
      declarations: { args: { name: { type: "string", description: "Who" } }, secrets: ["TOKEN"] },
    });
    expect(declarationsOf(defineScript({ run: () => null }))).toEqual({
      ok: true,
      declarations: { args: {}, secrets: [] },
    });
    expect(declarationsOf(42)).toMatchObject({ ok: false, code: "invalid_definition" });
  });

  it("keeps every field of an argument declaration that the script API defines", () => {
    // `Required<ArgSpec>` fails to compile when the script API gains a field this list lacks, and
    // the declaration schema of `script show` must then keep the new field too.
    const everyField = {
      type: "string",
      description: "Who",
      multiple: true,
      optional: true,
      default: ["Ada"],
      choices: ["Ada", "Grace"],
    } as const satisfies Required<ArgSpec>;

    expect(declarationsOf(defineScript({ args: { name: everyField }, run: () => null }))).toEqual({
      ok: true,
      declarations: { args: { name: everyField }, secrets: [] },
    });
  });

  it("keeps an unknown argument's inline value for the declarations check", () => {
    expect(inputFromWords({}, ["--colour=red", "--loud"])).toEqual({
      input: { colour: "red", loud: true },
      problems: [],
    });
  });
});
