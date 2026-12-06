import { Readable } from "node:stream";
import {
  executionLimits,
  runFailure,
  type OperatorRunRequest,
  type RunFailure,
} from "@tackup/definitions";
import { Schema } from "effect";

/** Classifies input transport failures before schema decoding or program construction. */
export class InputFailure extends Error {
  readonly outcome: RunFailure;
  constructor(outcome: RunFailure) {
    super(outcome.message);
    this.outcome = outcome;
  }
}
const failure = (code: string, message: string) =>
  new InputFailure(runFailure("invocation", code, message));
const interruption = () =>
  new InputFailure(
    runFailure("execution", "interrupted", "The run was interrupted while reading JSON input."),
  );
const readBounded = async (
  stream: AsyncIterable<Uint8Array>,
  signal?: AbortSignal,
): Promise<string> => {
  const chunks: Buffer[] = [];
  let bytes = 0;
  const iterator = stream[Symbol.asyncIterator]();
  for (;;) {
    if (signal?.aborted === true) {
      if (stream instanceof Readable) stream.destroy();
      throw interruption();
    }
    const next = await new Promise<IteratorResult<Uint8Array>>((resolve, reject) => {
      const aborted = () => {
        if (stream instanceof Readable) stream.destroy();
        reject(interruption());
      };
      signal?.addEventListener("abort", aborted, { once: true });
      void iterator.next().then(
        (item) => {
          signal?.removeEventListener("abort", aborted);
          resolve(item);
        },
        (error: unknown) => {
          signal?.removeEventListener("abort", aborted);
          reject(error);
        },
      );
    });
    if (next.done === true) break;
    bytes += next.value.length;
    if (bytes > executionLimits.inputBytes) {
      if (stream instanceof Readable) stream.destroy();
      throw failure("input_too_large", "JSON input exceeds the 1 MiB limit.");
    }
    chunks.push(Buffer.from(next.value));
  }
  return Buffer.concat(chunks).toString("utf8");
};

/** Reads the one JSON input a run takes, preserving the original value without runtime serialization. */
export const readRunInput = async (
  request: OperatorRunRequest,
  stdin: AsyncIterable<Uint8Array> = process.stdin,
  signal?: AbortSignal,
): Promise<Schema.Json> => {
  if (request.input !== undefined && request.words !== undefined)
    throw failure(
      "input_sources_conflict",
      "Choose one of --input or the script's arguments after --.",
    );
  let text = request.input ?? "{}";
  if (request.input === "-") {
    try {
      text = await readBounded(stdin, signal);
    } catch (error) {
      if (error instanceof InputFailure) throw error;
      throw failure("input_stdin_read_failed", "JSON input could not be read from standard input.");
    }
  }
  if (Buffer.byteLength(text) > executionLimits.inputBytes)
    throw failure("input_too_large", "JSON input exceeds the 1 MiB limit.");
  try {
    return Schema.decodeUnknownSync(Schema.Json)(JSON.parse(text));
  } catch {
    throw failure("input_json_invalid", "Input must be valid JSON.");
  }
};
