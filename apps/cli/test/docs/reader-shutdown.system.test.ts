import { mkdir, mkdtemp, readdir, readFile, realpath, writeFile } from "node:fs/promises";
import { createConnection, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { git } from "#test/support/git.ts";
import { runTackSync, tackEnvironment } from "#test/support/tack-process.ts";
import { sourceEntrypoint } from "#test/support/paths.ts";

async function until(check: () => boolean | Promise<boolean>, description: string) {
  const deadline = Date.now() + 20_000;
  while ((await check()) === false) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${description}`);
    await Bun.sleep(25);
  }
}

async function reservePort(port = 0) {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("Expected TCP address");
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error === undefined ? resolve() : reject(error))),
  );
  return address.port;
}

function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ESRCH") return false;
    throw error;
  }
}

function directChildren(pid: number): number[] {
  const result = Bun.spawnSync(["ps", "-axo", "pid=,ppid="]);
  expect(result.exitCode).toBe(0);
  const rows = result.stdout
    .toString()
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number));
  return rows
    .filter((row) => row[1] === pid)
    .flatMap((row) => (row[0] === undefined ? [] : [row[0]]));
}

function descendants(pid: number): number[] {
  return directChildren(pid).flatMap((child) => [child, ...descendants(child)]);
}

async function listening(port: number) {
  return new Promise<boolean>((resolve) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => {
      socket.destroy();
      resolve(false);
    });
  });
}

/** What the reader keeps in one project's cache under the state directory, and in `TMPDIR`. */
async function readerFiles(state: string, temporary: string) {
  const reader = join(state, "cache", "reader");
  const projects = await readdir(reader).catch(() => []);
  const cached = await Promise.all(
    projects.map(async (project) =>
      (await readdir(join(reader, project))).map((entry) => `${project}/${entry}`),
    ),
  );
  return {
    cache: cached.flat().map((entry) => entry.replace(/^demo-[0-9a-f]{12}\//, "")),
    temporary: (await readdir(temporary)).filter((name) => name.startsWith("tack-reader-")),
  };
}

/**
 * How a scenario ends the reader: a signal to the CLI, the engine dying under it, or the CLI's
 * terminal, where Ctrl-C (SIGINT) or closing it (SIGHUP) signals every process in its foreground
 * group, the engine included.
 */
type Stop = {
  readonly signal: "SIGINT" | "SIGTERM" | "SIGHUP" | "SIGKILL";
  readonly target: "cli" | "engine" | "terminal";
  readonly edit: boolean;
  readonly exitCode: number;
};

it.each<Stop>([
  { signal: "SIGINT", target: "cli", edit: false, exitCode: 130 },
  { signal: "SIGINT", target: "cli", edit: true, exitCode: 130 },
  { signal: "SIGTERM", target: "cli", edit: false, exitCode: 130 },
  { signal: "SIGHUP", target: "cli", edit: false, exitCode: 130 },
  { signal: "SIGINT", target: "terminal", edit: true, exitCode: 130 },
  { signal: "SIGHUP", target: "terminal", edit: true, exitCode: 130 },
  // A crashed engine runs none of its own cleanup.
  { signal: "SIGKILL", target: "engine", edit: false, exitCode: 1 },
])(
  "$signal to the $target releases the real reader, its generated folder and its cache (saved edit: $edit)",
  async ({ signal, target, edit, exitCode }) => {
    // Keep failures inspectable; every CLI and compiler write stays in this disposable fixture.
    const root = await realpath(await mkdtemp(join(tmpdir(), "tack-reader-shutdown-")));
    const home = join(root, "home");
    const state = join(root, "state");
    const temporary = join(root, "tmp");
    const project = join(root, "project");
    const source = join(root, "source");
    await Promise.all(
      [home, state, temporary, project, join(source, "knowledge")].map((path) =>
        mkdir(path, { recursive: true }),
      ),
    );
    const isolation = { home, state, temporary };
    const env = tackEnvironment(isolation);
    await git(project, ["init", "--quiet"]);
    await writeFile(
      join(source, "tack.yaml"),
      "version: 1\nname: source\ndocs:\n  - name: handbook\n    path: knowledge\n",
    );
    const document = join(source, "knowledge", "index.md");
    await writeFile(document, "# Handbook\n\nOriginal content.\n");
    for (const args of [
      ["state", "init"],
      ["extension", "enable", "docs"],
      ["source", "add", source, "--apply"],
      ["project", "add", "demo", "--repository-cwd", project, "--apply"],
      ["docs", "attach", "handbook", "--project", "demo"],
      ["docs", "configure", "--project", "demo", "--default", "handbook"],
      ["sync", "--no-adapters", "--project", "demo"],
      ["sync", "--no-adapters", "--project", "demo", "--apply"],
    ]) {
      const result = runTackSync(["--json", ...args], { ...isolation, cwd: project });
      expect(result.exitCode, result.stdout + result.stderr).toBe(0);
    }
    const port = await reservePort();
    let stdout = "";
    let stderr = "";
    // The test signals the live process mid-run, so it keeps its own handle on it.
    const cmd = [
      process.execPath,
      sourceEntrypoint,
      "--json",
      "docs",
      "serve",
      "--project",
      "demo",
      "--no-open",
      "--port",
      String(port),
    ];
    // A terminal signals its job through a real session: Python's standard pty module runs the CLI
    // in one on macOS and Linux CI, then presses Ctrl-C in it or closes it on request.
    const child =
      target === "terminal"
        ? Bun.spawn({
            cmd: ["python3", join(import.meta.dirname, "../support", "terminal-job.py"), ...cmd],
            cwd: project,
            env,
            stdin: "pipe",
            stdout: "pipe",
            stderr: "pipe",
          })
        : Bun.spawn({ cmd, cwd: project, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    const consume = async (stream: ReadableStream<Uint8Array>, append: (text: string) => void) => {
      for await (const chunk of stream) append(new TextDecoder().decode(chunk));
    };
    const streams = Promise.all([
      consume(child.stdout, (text) => {
        stdout += text;
      }),
      consume(child.stderr, (text) => {
        stderr += text;
      }),
    ]);
    let children: number[] = [];
    try {
      await until(
        () => stdout.includes('"command":"docs serve"') && stdout.includes('"status":"success"'),
        "CLI ready envelope",
      );
      children = descendants(child.pid);
      expect(children.length).toBeGreaterThan(0);
      const revision = async () => {
        try {
          const response = await fetch(`http://127.0.0.1:${port}/__tack/status`, {
            signal: AbortSignal.timeout(1000),
          });
          const body: unknown = await response.json();
          return typeof body === "object" &&
            body !== null &&
            "revision" in body &&
            typeof body.revision === "string"
            ? body.revision
            : undefined;
        } catch {
          return undefined;
        }
      };
      const initial = await revision();
      expect(initial).toBeTypeOf("string");
      if (edit === true) {
        await writeFile(document, "# Handbook\n\nSaved edit.\n");
        // The status revision is published only after the replacement compiler finishes.
        await until(async () => {
          const current = await revision();
          return current !== undefined && current !== initial;
        }, "saved-edit compilation");
        children = [...new Set([...children, ...descendants(child.pid)])];
      }
      // The session builds in the project's cache, which it holds, not in a private folder.
      expect(await readerFiles(state, temporary)).toEqual({
        cache: expect.arrayContaining(["session.lock", "generated"]),
        temporary: [],
      });
      if (target === "cli") child.kill(signal);
      else if (target === "terminal") {
        await child.stdin?.write(signal === "SIGINT" ? "interrupt\n" : "close\n");
        await child.stdin?.end();
      } else {
        // The CLI opens no browser here, so its only direct child is the reader engine.
        const [engine, ...others] = directChildren(child.pid);
        expect(others).toEqual([]);
        if (engine === undefined) throw new Error("Expected the reader engine process");
        process.kill(engine, signal);
      }
      await until(() => child.exitCode !== null, "CLI exit");
      expect(await child.exited).toBe(exitCode);
      await streams;
      await until(() => children.every((pid) => alive(pid) === false), "reader children to exit");
      expect(alive(child.pid)).toBe(false);
      expect(await listening(port)).toBe(false);
      expect(await reservePort(port)).toBe(port);
      expect(stdout + stderr).not.toContain("ObjectRef is not unref");
      // The generated folder and the lock go; only the build cache stays, for the next session.
      const left = await readerFiles(state, temporary);
      expect(left.cache.filter((entry) => entry !== "build")).toEqual([]);
      expect(left.temporary).toEqual([]);
      // What the build folder keeps is versioned by the one key its manifest names.
      const [cached = ""] = await readdir(join(state, "cache", "reader"));
      const build = join(state, "cache", "reader", cached, "build");
      expect(JSON.parse(await readFile(join(build, "cache.json"), "utf8"))).toEqual({
        key: expect.stringMatching(/^[0-9a-f]{32}$/),
        written: expect.any(String),
      });
      expect(await readdir(build)).toEqual(expect.arrayContaining(["corpus", "reader", "stamps"]));
      // Each page's facts, kept for the next session: those of the last save, written whole.
      const kept = await readdir(join(build, "corpus"));
      expect(kept).toEqual([expect.stringMatching(/\.json$/)]);
      expect(await readFile(join(build, "corpus", kept[0] ?? ""), "utf8")).toContain(
        edit === true ? "Saved edit." : "Original content.",
      );
    } finally {
      if (child.exitCode === null) child.kill("SIGINT");
      await until(() => child.exitCode !== null, "cleanup CLI exit");
      await child.exited;
      for (const pid of children) {
        if (alive(pid) === true) process.kill(pid, "SIGTERM");
      }
      await streams;
    }
  },
  60_000,
);
