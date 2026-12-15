import { afterEach, describe, expect, it, vi } from "vitest";
import { chmod, mkdir, readdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { testFolder } from "@tackup/test-kit/folders";
import { fileURLToPath } from "node:url";
import { Effect, Exit, Fiber, Scope, Stream } from "effect";
import { readerProcesses, type ReaderProcess } from "./host.ts";
import { readerEngine, startReader } from "./server.ts";
import { runReader } from "./server.test-support.ts";
import type { ReaderProjectInput } from "./types.ts";

const scriptedEngine = fileURLToPath(
  new URL("../fixtures/engine/scripted-engine.ts", import.meta.url),
);
const realEngine = { ...readerEngine };

afterEach(() => {
  Object.assign(readerEngine, realEngine);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const input = (root: string): ReaderProjectInput => ({
  project: { name: "Reader fixture", root },
  resources: [],
  issues: [],
});

/** Starts the scripted engine, which does what `script` says, instead of the real one. */
const scripted = (script: object = { start: "ready" }) => {
  readerEngine.entry = scriptedEngine;
  vi.stubEnv("TACK_SCRIPTED_ENGINE", JSON.stringify(script));
};

/** The generated folder the engine was asked to build in, which the scripted engine puts in its URL. */
const generatedOf = (url: string) => new URL(url).searchParams.get("generated") ?? "";

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

/** Replaces the browser opener: it exits as `opener` says, or throws when it cannot start. */
const browser = (opener: "success" | "failure" | "throw" = "success") => {
  const commands: Array<ReadonlyArray<string>> = [];
  vi.spyOn(readerProcesses, "spawn").mockImplementation((options) => {
    commands.push(options.cmd);
    if (opener === "throw") throw new Error("Browser opener unavailable");
    // The server reads only the opener's exit.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The browser mock needs only its exit promise.
    return { exited: Promise.resolve(opener === "failure" ? 1 : 0) } as unknown as ReaderProcess;
  });
  return commands;
};

describe("reader engine boundary", () => {
  it("answers the engine's URL, and forwards its output and its own log lines", async () => {
    scripted();
    const root = await testFolder();
    const messages: string[] = [];
    const server = await runReader({
      input: input(root),
      port: 0,
      open: false,
      diagnostic: (message) => messages.push(message),
    });
    try {
      expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:0\/\?generated=/);
      await vi.waitFor(() =>
        expect(messages.join("")).toMatch(
          /(?=[\s\S]*engine output\n)(?=[\s\S]*engine diagnostic\n)(?=[\s\S]*engine log line\n)/,
        ),
      );
    } finally {
      await server.close();
    }
  });

  it("hands the engine the review folder, and streams the reviews it saves", async () => {
    scripted();
    const root = await testFolder();
    const reviews = join(root, "reviews");
    const scope = Effect.runSync(Scope.make());
    try {
      const session = await Effect.runPromise(
        startReader({
          input: input(root),
          port: 0,
          open: false,
          reviewDirectory: reviews,
          diagnostic: () => undefined,
        }).pipe(Scope.provide(scope)),
      );
      expect(new URL(session.url).searchParams.get("reviews")).toBe(reviews);
      const [saved] = await Effect.runPromise(Stream.runCollect(Stream.take(session.reviews, 1)));
      expect(saved).toEqual({
        batch: "20261202T002655Z-abcdef",
        page: "/Users/ada/plan.mdx",
        comments: 2,
        answers: 1,
      });
    } finally {
      await Effect.runPromise(Scope.close(scope, Exit.void));
    }
  });

  it.each([
    ["configuration", { kind: "configuration", message: "Scripted configuration refusal." }],
    ["port-in-use", { kind: "port-in-use", message: "Scripted port-in-use refusal.", port: 4310 }],
    ["engine", { kind: "engine", message: "Scripted engine refusal." }],
  ] as const)("fails with the engine's typed %s refusal", async (start, error) => {
    scripted({ start });
    const root = await testFolder();
    await expect(
      runReader({ input: input(root), port: 4310, open: false, diagnostic: () => undefined }),
    ).rejects.toMatchObject({ _tag: "ReaderEngineStartError", ...error });
  });

  it("fails when the engine exits before it is ready, and removes its generated folder", async () => {
    scripted({ start: "exit" });
    const cache = await testFolder();
    await expect(
      runReader({
        input: input(cache),
        cacheDirectory: cache,
        open: false,
        diagnostic: () => undefined,
      }),
    ).rejects.toMatchObject({
      _tag: "ReaderEngineStartError",
      kind: "engine",
      message: expect.stringContaining("Reader engine stopped (exit 3)."),
    });
    expect(await exists(join(cache, "generated"))).toBe(false);
  });

  it("fails when the engine cannot run at all", async () => {
    readerEngine.entry = join(await testFolder(), "missing-engine.ts");
    const root = await testFolder();
    await expect(
      runReader({ input: input(root), open: false, diagnostic: () => undefined }),
    ).rejects.toMatchObject({ _tag: "ReaderEngineStartError", kind: "engine" });
  });

  it("gives up on an engine that never answers, and ends it", async () => {
    scripted({ start: "hang" });
    readerEngine.deadline = 500;
    const cache = await testFolder();
    await expect(
      runReader({
        input: input(cache),
        cacheDirectory: cache,
        open: false,
        diagnostic: () => undefined,
      }),
    ).rejects.toMatchObject({
      kind: "engine",
      message: "Reader engine did not become ready within 0.5 seconds.",
    });
    expect(await exists(join(cache, "generated"))).toBe(false);
  });

  it("ends the engine and removes its generated folder when the start is interrupted", async () => {
    scripted({ start: "hang" });
    const cache = await testFolder();
    const fiber = Effect.runFork(
      Effect.scoped(
        startReader({
          input: input(cache),
          cacheDirectory: cache,
          open: false,
          diagnostic: () => undefined,
        }),
      ),
    );
    await vi.waitFor(async () => expect(await exists(join(cache, "generated"))).toBe(true));
    await Effect.runPromise(Fiber.interrupt(fiber));
    expect(await exists(join(cache, "generated"))).toBe(false);
  });

  it("reports an engine that stops on its own after it is ready, then removes its generated folder", async () => {
    scripted({ start: "ready", exitAfterReady: { code: 4, after: 100 } });
    const root = await testFolder();
    const server = await runReader({
      input: input(root),
      open: false,
      diagnostic: () => undefined,
    });
    await expect(server.closed).rejects.toMatchObject({
      kind: "engine",
      message: "Reader engine stopped (exit 4).",
    });
    await server.close();
    expect(await exists(generatedOf(server.url))).toBe(false);
  });

  it("ignores frames that are not the engine's messages", async () => {
    scripted({ start: "ready", junk: true });
    const root = await testFolder();
    const server = await runReader({
      input: input(root),
      open: false,
      diagnostic: () => undefined,
    });
    await server.close();
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:4173\//);
  });

  it("kills an engine that ignores SIGTERM once five seconds have passed", async () => {
    scripted({ start: "ready", ignoreTerm: true });
    const root = await testFolder();
    const server = await runReader({
      input: input(root),
      open: false,
      diagnostic: () => undefined,
    });
    const started = Date.now();
    await server.close();
    expect(Date.now() - started).toBeGreaterThanOrEqual(4_900);
    expect(await exists(generatedOf(server.url))).toBe(false);
  }, 20_000);

  it("closes once however often it is closed, and only after the engine has ended", async () => {
    scripted();
    const root = await testFolder();
    const server = await runReader({
      input: input(root),
      open: false,
      diagnostic: () => undefined,
    });
    const generated = generatedOf(server.url);
    expect(await exists(generated)).toBe(true);
    await Promise.all([server.close(), server.close()]);
    await server.closed;
    expect(await exists(generated)).toBe(false);
  });

  it.each(["darwin", "win32", "linux"] as const)(
    "opens the URL with the %s browser opener",
    async (platform) => {
      scripted();
      const commands = browser();
      const descriptor = Object.getOwnPropertyDescriptor(process, "platform");
      if (descriptor === undefined) throw new Error("Expected a process platform descriptor");
      const root = await testFolder();
      Object.defineProperty(process, "platform", { value: platform });
      try {
        const server = await runReader({ input: input(root), diagnostic: () => undefined });
        await server.close();
        expect(commands).toEqual([
          platform === "darwin"
            ? ["open", server.url]
            : platform === "win32"
              ? ["cmd", "/c", "start", "", server.url]
              : ["xdg-open", server.url],
        ]);
      } finally {
        Object.defineProperty(process, "platform", descriptor);
      }
    },
  );

  it.each(["failure", "throw"] as const)(
    "prints a usable URL when the browser opener reports %s",
    async (opener) => {
      scripted();
      browser(opener);
      const root = await testFolder();
      const messages: string[] = [];
      const server = await runReader({
        input: input(root),
        diagnostic: (message) => messages.push(message),
      });
      try {
        await vi.waitFor(() => expect(messages).toContain(`Open ${server.url} in your browser.\n`));
      } finally {
        await server.close();
      }
    },
  );
});

describe("reader generated folder", () => {
  it("without a cache directory, builds in a private folder in TMPDIR and removes it on close", async () => {
    scripted();
    const root = await testFolder();
    const temporary = await testFolder();
    vi.stubEnv("TMPDIR", temporary);
    const server = await runReader({
      input: input(root),
      open: false,
      diagnostic: () => undefined,
    });
    expect(generatedOf(server.url).startsWith(join(temporary, "tack-reader-generated-"))).toBe(
      true,
    );
    await server.close();
    expect(await readdir(temporary)).toEqual([]);
  });

  it("builds in the cache directory, replaces a stale generated folder and keeps the build cache on close", async () => {
    scripted();
    const cache = await testFolder();
    await mkdir(join(cache, "generated", "pages"), { recursive: true });
    await writeFile(join(cache, "generated", "pages", "stale.tsx"), "");
    await mkdir(join(cache, "build"));
    const server = await runReader({
      input: input(cache),
      cacheDirectory: cache,
      open: false,
      diagnostic: () => undefined,
    });
    expect(generatedOf(server.url)).toBe(join(cache, "generated"));
    expect(await readdir(join(cache, "generated"))).toEqual([]);
    await server.close();
    expect(await readdir(cache)).toEqual(["build"]);
  });

  it("removes the files an engine killed in mid-write left half written, and keeps the whole ones", async () => {
    scripted({
      start: "ready",
      exitAfterReady: { code: 4, after: 0 },
      halfWritten: ["cache.json.0000.partial", "corpus/a.json.0000.partial", "corpus/b.json"],
    });
    const cache = await testFolder();
    const server = await runReader({
      input: input(cache),
      cacheDirectory: cache,
      open: false,
      diagnostic: () => undefined,
    });
    await expect(server.closed).rejects.toMatchObject({ kind: "engine" });
    await server.close();
    expect((await readdir(join(cache, "build"), { recursive: true })).sort()).toEqual([
      "corpus",
      join("corpus", "b.json"),
    ]);
  });

  it("reports a generated folder and a half-written file it could not remove", async () => {
    scripted({ start: "ready", halfWritten: ["corpus/a.json.0000.partial"] });
    const cache = await testFolder();
    const diagnostics: string[] = [];
    const server = await runReader({
      input: input(cache),
      cacheDirectory: cache,
      open: false,
      diagnostic: (message) => diagnostics.push(message),
    });
    const generated = join(cache, "generated");
    const corpus = join(cache, "build", "corpus");
    // A read-only folder keeps a file in it, so its removal fails.
    await writeFile(join(generated, "index.tsx"), "");
    await Promise.all([generated, corpus].map((folder) => chmod(folder, 0o500)));
    try {
      await server.close();
      expect(diagnostics.join("")).toContain(
        `Could not remove the reader's generated folder ${generated}:`,
      );
      expect(diagnostics.join("")).toContain(
        `Could not remove half-written files from the reader cache ${join(cache, "build")}:`,
      );
    } finally {
      await Promise.all([generated, corpus].map((folder) => chmod(folder, 0o700)));
    }
  });

  it("fails before starting an engine when the generated folder cannot be prepared", async () => {
    scripted();
    const cache = await testFolder();
    await writeFile(join(cache, "generated"), "");
    await chmod(cache, 0o500);
    try {
      await expect(
        runReader({ input: input(cache), cacheDirectory: cache, open: false }),
      ).rejects.toMatchObject({
        kind: "engine",
        message: expect.stringContaining("Could not prepare the reader's generated folder:"),
      });
    } finally {
      await chmod(cache, 0o700);
    }
  });
});

it("scopes a session: closing its scope ends the engine", async () => {
  scripted();
  const root = await testFolder();
  const scope = Effect.runSync(Scope.make());
  const session = await Effect.runPromise(
    startReader({ input: input(root), open: false, diagnostic: () => undefined }).pipe(
      Scope.provide(scope),
    ),
  );
  const generated = generatedOf(session.url);
  await Effect.runPromise(Scope.close(scope, Exit.void));
  expect(await exists(generated)).toBe(false);
});
