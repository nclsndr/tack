// Coverage skip: this worker entrypoint runs only in the supervised child, invisible to parent coverage.
/* v8 ignore start -- @preserve */
import { createReadStream, writeFileSync } from "node:fs";
import { Socket } from "node:net";
import { pathToFileURL } from "node:url";
import { Schema } from "effect";
import {
  CapabilitiesPayloadSchema,
  decodePayload,
  encodeFrame,
  FrameDecoder,
  ProtocolFailure,
  StartPayloadSchema,
  type Frame,
  type WorkerFailure,
} from "./protocol.ts";
import { makeLiveShell } from "./shell.ts";
import { publishedPackageName } from "@tackup/definitions";
import { declarationsOf, prepareScript } from "./script-api-adapter.ts";
import { describeLoadFailure } from "./load-failure.ts";
import { runProgram } from "./script-run.ts";
import { installScriptApi, scriptApiUrl } from "./script-api-hooks.ts";
import { secretScrubber } from "./secrets.ts";
import { currentRuntime } from "./worker-invocation.ts";

// A script imports the Tack that runs it under the published name; nothing is installed.
installScriptApi(publishedPackageName, scriptApiUrl);

// On Node a socket reads the control pipe: a file stream reads it on a thread-pool thread, which
// Node joins when the process exits, so a pending read would keep an exiting worker alive forever.
// Bun's socket never reads the pipe, and its file stream does not block the exit.
const input =
  currentRuntime() === "node"
    ? new Socket({ fd: 3, readable: true, writable: false })
    : createReadStream("", { fd: 3, autoClose: true });
/** The private pipe the worker reports to the supervisor on. */
const reportPipe = 4;
const decoder = new FrameDecoder();
const abort = new AbortController();
let runId: string | undefined;
let state: "starting" | "loading" | "requirements" | "running" | "terminal" = "starting";
let capabilities: ((frame: Frame) => void) | undefined;
/**
 * Reports one frame, written whole before this returns. The script can end the process at any
 * moment with `process.exit`, which drops what a stream still holds: the stage the run entered, its
 * log lines, or the command the supervisor must stop. Nothing may follow the terminal report.
 */
const send = (kind: Frame["kind"], payload: Schema.Json) => {
  if (runId === undefined || state === "terminal") throw new ProtocolFailure();
  writeFileSync(reportPipe, encodeFrame({ version: 1, runId, kind, payload }));
};
/**
 * The first error the script lets escape while `run` is pending: an unhandled rejection or an
 * exception from a callback. The run reports it as the script's defect, where the runtime would
 * otherwise end the worker without an outcome.
 */
const uncaught = Promise.withResolvers<unknown>();
const hearUncaught = (error: unknown) => uncaught.resolve(error);
const listenForUncaught = (listening: boolean) => {
  for (const event of ["uncaughtException", "unhandledRejection"] as const)
    if (listening === true) process.on(event, hearUncaught);
    else process.off(event, hearUncaught);
};
const terminal = async (payload: Schema.Json) => {
  // After the terminal report the runtime's own handling of an uncaught error applies again.
  listenForUncaught(false);
  send("terminal", payload);
  state = "terminal";
  input.destroy();
};
const failure = (
  stage: WorkerFailure["stage"],
  code: WorkerFailure["code"],
  message: string,
  diagnostics?: Schema.Json,
) =>
  terminal({
    failure: { stage, code, message },
    ...(diagnostics === undefined ? {} : { diagnostics }),
  });
const diagnostic = (error: unknown): Schema.Json => ({
  message: error instanceof Error ? error.message.slice(0, 65536) : "Unknown worker failure.",
  ...(error instanceof Error && error.stack !== undefined
    ? { stack: error.stack.slice(0, 65536) }
    : {}),
});

const execute = async (frame: Frame) => {
  const start = decodePayload(StartPayloadSchema, frame.payload);
  state = "loading";
  send("stage", { stage: "load" });
  let imported: unknown;
  try {
    imported = await import(pathToFileURL(start.entrypoint).href);
  } catch (error) {
    if (error instanceof Error && error.name === "ScriptDefinitionError") {
      await failure("load", "invalid_definition", error.message);
      return;
    }
    // No secret is supplied before the script loads, so there is none to scrub yet.
    const loadFailure = describeLoadFailure(error, {
      sourcePath: start.sourcePath,
      scrub: (text) => text,
    });
    await terminal({
      failure: {
        stage: "load",
        code: loadFailure.code,
        message: loadFailure.message,
        error: Schema.decodeUnknownSync(Schema.Json)(loadFailure.report),
      },
      diagnostics: diagnostic(error),
    });
    return;
  }
  const exported =
    typeof imported === "object" && imported !== null && "default" in imported
      ? imported.default
      : undefined;
  if (start.describe === true) {
    const declared = declarationsOf(exported);
    if (declared.ok === false) await failure("preflight", declared.code, declared.message);
    else
      await terminal({
        described: Schema.decodeUnknownSync(Schema.Json)(declared.declarations),
      });
    return;
  }
  const prepared = prepareScript(
    exported,
    start.input,
    { cwd: start.cwd, sourcePath: start.sourcePath },
    start.words,
  );
  if (prepared.ok === false) {
    await failure("preflight", prepared.code, prepared.message);
    return;
  }
  state = "requirements";
  const received = new Promise<Frame>((resolve) => {
    capabilities = resolve;
  });
  send("requirements", { secrets: [...prepared.script.secrets], services: ["Shell"] });
  const supplied = decodePayload(CapabilitiesPayloadSchema, (await received).payload);
  state = "running";
  listenForUncaught(true);
  send("stage", { stage: "execution" });
  const program = prepared.script.program({
    secrets: supplied.secrets,
    uncaught: uncaught.promise,
    shell: makeLiveShell({
      cwd: start.cwd,
      environment: process.env,
      scrubber: secretScrubber(Object.values(supplied.secrets)),
      onOutput: (content) => send("log", { source: "shell", content }),
      onStart: (pid) => send("shell-start", { pid }),
      onEnd: (pid) => send("shell-end", { pid }),
    }),
  });
  const { truncation, ...core } = await runProgram(program, {
    signal: abort.signal,
    onLog: (content) => send("log", { source: "script", content }),
  });
  await terminal({
    core: Schema.decodeUnknownSync(Schema.Json)(core),
    coreTruncation: Schema.decodeUnknownSync(Schema.Json)(truncation),
  });
};

input.on("data", (chunk: Buffer | string) => {
  try {
    for (const frame of decoder.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk)) {
      if (runId !== undefined && frame.runId !== runId) throw new ProtocolFailure();
      if (frame.kind === "start" && state === "starting") {
        runId = frame.runId;
        state = "loading";
        void execute(frame)
          .catch(async (error: unknown) => {
            if (state !== "terminal")
              await failure(
                "worker",
                error instanceof ProtocolFailure ? "protocol_failure" : "worker_failure",
                "The worker could not complete the run.",
                diagnostic(error),
              );
          })
          .catch(() => {
            process.exitCode = 3;
            input.destroy();
          });
      } else if (
        frame.kind === "capabilities" &&
        state === "requirements" &&
        capabilities !== undefined
      ) {
        capabilities(frame);
        capabilities = undefined;
      } else if (frame.kind === "cancel" && state !== "starting" && state !== "terminal")
        abort.abort();
      else throw new ProtocolFailure();
    }
  } catch {
    process.exitCode = 3;
    input.destroy();
  }
});
input.on("end", () => {
  if (state !== "terminal") {
    abort.abort();
    process.exitCode = 3;
  }
});
/* v8 ignore stop -- @preserve */
