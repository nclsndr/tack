import { writeFileSync } from "node:fs";
import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { errorReportLimits } from "@tackup/definitions";
import { describeError } from "./error-report.ts";
import { compiledModule } from "./script-api-loader.ts";

let root = "";
beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "tack-error-report-")));
  await mkdir(join(root, "scripts/lib"), { recursive: true });
  await writeFile(
    join(root, "scripts/lib/manifest.ts"),
    [
      "export const ownerTeams = (manifest: Manifest) =>",
      "  manifest.owners!.map((owner) => owner.team.toUpperCase());",
      "",
      "export const summarize = (manifest: Manifest) => ownerTeams(manifest);",
      `export const token = "s3cret"; ${"x".repeat(300)}`,
    ].join("\n"),
  );
});

const scrub = (text: string) => text.replaceAll("s3cret", "<redacted>");
/** An error whose stack is the given frame lines, as the runtime would print them. */
const thrown = (message: string, frames: ReadonlyArray<string>, name = "Error") => {
  const error = new Error(message);
  error.name = name;
  error.stack = [`${name}: ${message}`, ...frames.map((frame) => `    at ${frame}`)].join("\n");
  return error;
};

describe("describing what a script threw", () => {
  it.each([
    ["Node, with file URLs", (path: string) => pathToFileURL(path).href, "ownerTeams (file:///"],
    ["Bun, with paths", (path: string) => path, "ownerTeams ("],
  ])("keeps only the script's own frames on %s", (_runtime, place) => {
    const manifest = place(join(root, "scripts/lib/manifest.ts"));
    const error = thrown(
      "Cannot read properties of undefined (reading 'map')\nsecond line",
      [
        `ownerTeams (${manifest}:2:20)`,
        `async summarize (${manifest}:4:51)`,
        `<anonymous> (${manifest}:1:1)`,
        `async ${manifest}:3:7`,
        `Object.<anonymous> (${manifest}:5:1)`,
        `${place(`${root}-sibling/scripts/run.ts`)}:1:1`,
        `${place(join(root, "node_modules/lib/index.js"))}:1:1`,
        `processTicksAndRejections (node:internal/process/task_queues:105:5)`,
        `run (${place("/opt/tack/dist/worker-1.js")}:3:3)`,
      ],
      "TypeError",
    );

    expect(describeError(error, { sourcePath: root, scrub })).toEqual({
      name: "TypeError",
      message: "Cannot read properties of undefined (reading 'map')\nsecond line",
      location: { function: "ownerTeams", file: "scripts/lib/manifest.ts", line: 2, column: 20 },
      source: "  manifest.owners!.map((owner) => owner.team.toUpperCase());",
      frames: [
        { function: "ownerTeams", file: "scripts/lib/manifest.ts", line: 2, column: 20 },
        { function: "summarize", file: "scripts/lib/manifest.ts", line: 4, column: 51 },
        { file: "scripts/lib/manifest.ts", line: 1, column: 1 },
        { file: "scripts/lib/manifest.ts", line: 3, column: 7 },
        { file: "scripts/lib/manifest.ts", line: 5, column: 1 },
      ],
    });
  });

  it("places a frame of a module compiled on Node at its TypeScript column", () => {
    const path = join(root, "scripts/typed.ts");
    const line =
      "export const teams = (manifest: Manifest): string[] => manifest.owners!.map(team);";
    writeFileSync(path, `${line}\n`);
    const generated = compiledModule(pathToFileURL(path).href).source.split("\n")[0] ?? "";
    const error = thrown("x", [
      `teams (${pathToFileURL(path).href}:1:${generated.indexOf(".map") + 1})`,
    ]);

    expect(describeError(error, { sourcePath: root, scrub }).location).toEqual({
      function: "teams",
      file: "scripts/typed.ts",
      line: 1,
      column: line.indexOf(".map") + 1,
    });
  });

  it("keeps every frame of an error whose message changed after it was thrown", () => {
    const error = thrown("short", [`run (${join(root, "scripts/lib/manifest.ts")}:2:3)`]);
    error.message = "now\nthree\nlines";

    expect(describeError(error, { sourcePath: root, scrub }).frames).toEqual([
      { function: "run", file: "scripts/lib/manifest.ts", line: 2, column: 3 },
    ]);
  });

  it("follows causes and an aggregate's errors, scrubbing every text and keeping short codes", () => {
    const refused = Object.assign(
      thrown("connect ECONNREFUSED with Bearer s3cret", [
        `fetchStatus (${join(root, "scripts/lib/manifest.ts")}:5:1)`,
      ]),
      { code: "ECONNREFUSED" },
    );
    const wrapped = new Error("Could not reach the deploy API.", { cause: refused });
    wrapped.stack = "Error: Could not reach the deploy API.";
    const aggregate = new AggregateError(
      [new Error("first"), Object.assign(new Error("second"), { code: "not a constant" })],
      "Two checks failed.",
      { cause: wrapped },
    );

    const report = describeError(aggregate, { sourcePath: root, scrub });

    expect(report.causes).toEqual([
      { name: "Error", message: "Could not reach the deploy API." },
      {
        name: "Error",
        message: "connect ECONNREFUSED with Bearer <redacted>",
        code: "ECONNREFUSED",
        location: { function: "fetchStatus", file: "scripts/lib/manifest.ts", line: 5, column: 1 },
        // Scrubbed before it is cut to 200 characters.
        source: `export const token = "<redacted>"; ${"x".repeat(165)}`,
      },
    ]);
    expect(report.errors?.map(({ message, code }) => ({ message, code }))).toEqual([
      { message: "first", code: undefined },
      { message: "second", code: undefined },
    ]);
  });

  it("keeps ten of the script's frames and counts the others", () => {
    const frames = Array.from(
      { length: 13 },
      (_, index) => `step${index} (${join(root, "scripts/lib/manifest.ts")}:${index + 1}:1)`,
    );
    const report = describeError(thrown("deep", frames), { sourcePath: root, scrub });

    expect(report.frames).toHaveLength(10);
    expect(report.omittedFrames).toBe(3);
  });

  it("stops at a cause that loops back", () => {
    const first = new Error("first");
    const second = new Error("second", { cause: first });
    first.cause = second;

    expect(describeError(first, { sourcePath: root, scrub }).causes).toEqual([
      expect.objectContaining({ message: "second" }),
    ]);
  });

  it.each([
    ["a file it cannot read", "scripts/gone.ts", 1],
    ["a line past the file's end", "scripts/lib/manifest.ts", 99],
  ])("leaves out the source line of %s", (_case, file, line) => {
    const report = describeError(thrown("gone", [`${join(root, file)}:${line}:1`]), {
      sourcePath: root,
      scrub,
    });

    expect(report).toEqual({
      name: "Error",
      message: "gone",
      location: { file, line, column: 1 },
      frames: [{ file, line, column: 1 }],
    });
  });

  it("scrubs a thrown string before quoting it, so a secret with quotes or newlines stays hidden", () => {
    const secret = 'pa"ss\\word\nnext';
    const hide = (text: string) => text.replaceAll(secret, "<redacted>");
    const report = describeError(secret, { sourcePath: root, scrub: hide });
    const wrapped = describeError(new Error("outer", { cause: secret }), {
      sourcePath: root,
      scrub: hide,
    });

    expect(report.message).toBe(
      'The script threw "<redacted>", not an Error. Throw an Error, or call fail(message, details) to return data.',
    );
    expect(wrapped.causes).toEqual([{ name: "string", message: '"<redacted>"' }]);
  });

  it("cuts a long thrown string so the message stays within its limit and keeps its advice", () => {
    const { message } = describeError("x".repeat(5000), { sourcePath: root, scrub });

    expect(message).toHaveLength(errorReportLimits.messageLength);
    expect(message.endsWith("Throw an Error, or call fail(message, details) to return data.")).toBe(
      true,
    );
  });

  it.each([
    [{ status: 500, reason: "s3cret" }, "an object with keys status, reason"],
    [{}, "an object with no keys"],
    [[1, 2, 3], "an array of 3 items"],
    ["refused s3cret", '"refused <redacted>"'],
    [42, "42"],
    [null, "null"],
  ])("names the type, not the values, of a thrown %j", (value, kind) => {
    expect(describeError(value, { sourcePath: root, scrub })).toEqual({
      name: typeof value,
      message: `The script threw ${kind}, not an Error. Throw an Error, or call fail(message, details) to return data.`,
    });
  });
});
