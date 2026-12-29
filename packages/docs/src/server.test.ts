import { stringify } from "yaml";
import { describe, expect, it, vi } from "vitest";
import { testFolder } from "@tackup/test-kit/folders";
import { writeFile, readFile, realpath, rm } from "node:fs/promises";
import { join } from "node:path";
import { request } from "node:http";
import { createServer } from "node:net";
import { Effect, Fiber } from "effect";
import { startReader as startScopedReader } from "./server.ts";
import { readerEvents, runReader as startProjectReader } from "./server.test-support.ts";
import type { ReaderProjectInput } from "./types.ts";
const configuration = { content: [{ root: "pages", include: ["*.mdx"], exclude: [] }] };
/** Declares the fixture's docs entry in its source `tack.yaml`, with these reader settings. */
function declare(root: string, reader: unknown) {
  return writeFile(
    join(root, "tack.yaml"),
    stringify({ version: 1, docs: [{ name: "docs", path: ".", reader }] }),
  );
}
async function fixture() {
  const root = await testFolder({
    "pages/index.mdx": "---\ntitle: Local reader\n---\n# Local reader\n\nSaved content.\n",
  });
  await declare(root, configuration);
  return root;
}
function readerInput(root: string): ReaderProjectInput {
  return {
    project: { name: "Reader fixture", root },
    resources: [
      {
        sourceRegistrationId: "reader-fixture",

        name: "docs",
        sourcePath: root,
        directoryPath: root,
        readerConfig: { kind: "source", path: "tack.yaml" },
      },
    ],
    issues: [],
  };
}
/** Reads the small status the browser checks for saved changes. */
/** Asks the reader's hot-update socket for an upgrade from a page of this origin. */
function socketUpgrade(url: string, origin: string): Promise<number | "closed"> {
  const { hostname, port } = new URL(url);
  return new Promise((resolve) => {
    const sent = request({
      host: hostname,
      port,
      path: "/rsbuild-hmr?token=none",
      headers: { Connection: "Upgrade", Upgrade: "websocket", Origin: origin },
    });
    sent.on("response", (response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    });
    sent.on("upgrade", (response, socket) => {
      socket.destroy();
      resolve(response.statusCode ?? 0);
    });
    sent.on("error", () => resolve("closed"));
    sent.end();
  });
}

async function status(url: string): Promise<{ revision: string; error: string }> {
  const response = await fetch(url + "/__tack/status");
  if (response.ok === false) throw new Error(`Reader status ${response.status}`);
  return response.json();
}
type Corpus = {
  pages: { title: string }[];
  issues: unknown[];
  complete: boolean;
  revision: string;
};
const titles = (corpus: Corpus) => corpus.pages.map((doc) => doc.title);
/**
 * Waits for the reader to serve the corpus loaded from the saved files: the status revision it
 * published is the one the corpus, loaded from those files on request, reports. A request can fail,
 * as the browser's own status checks can, and is tried again.
 * @returns One corpus and status pair read from that served corpus.
 */
function published(url: string): Promise<{ corpus: Corpus; status: { error: string } }> {
  return vi.waitFor(
    async () => {
      const [corpus, live] = await Promise.all([
        fetch(url + "/__tack/corpus").then((response): Promise<Corpus> => response.json()),
        status(url),
      ]);
      if (live.revision !== corpus.revision)
        throw new Error(`The reader still serves ${live.revision}, not ${corpus.revision}.`);
      return { corpus, status: live };
    },
    { timeout: 12000, interval: 200 },
  );
}
/**
 * The compiled code of every page and source module the reader serves. Each compiles when
 * the browser first opens it, so this opens them all as the browser does: it posts each one's
 * lazy-compilation key to Rspack's trigger, waits until the entry lists its own chunk, and reads
 * those chunks.
 */
async function compiledPages(url: string): Promise<string> {
  const read = async (path: string) => (await fetch(url + path)).text();
  const chunkNames = (entry: string) => [
    ...new Set([...entry.matchAll(/\["([^"]+)","[a-f0-9]+"\]/g)].map((match) => match[1] ?? "")),
  ];
  const chunks = async () => {
    const names = chunkNames(await read("/static/js/index.js"));
    return Promise.all(names.map((name) => read(`/static/js/async/${name}.js`)));
  };
  // A chunk name may be shortened: a proxy is told by its code, which names its module and key.
  const proxies = (await chunks()).flatMap((code) => {
    const id = /"([^"]+)!lazy-compilation-proxy"\(module/.exec(code)?.[1];
    const key = /var data = ("(?:[^"\\]|\\.)*");/.exec(code)?.[1];
    const trigger = /var __resourceQuery = "\?([^"]+)";/.exec(code)?.[1];
    return id === undefined || key === undefined || trigger === undefined
      ? []
      : [{ id, key: String(JSON.parse(key)), trigger: decodeURIComponent(trigger) }];
  });
  if (proxies.length === 0) throw new Error("The reader serves no module to open.");
  await fetch(url + (proxies[0]?.trigger ?? ""), {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: proxies.map((proxy) => proxy.key).join("\n"),
  });
  return vi.waitFor(
    async () => {
      const compiled = (await chunks()).filter(
        (code) =>
          code.includes("!lazy-compilation-proxy") === false &&
          proxies.some((proxy) => code.includes(`"${proxy.id}"(`)),
      );
      const missing = proxies.filter((proxy) =>
        compiled.every((code) => code.includes(`"${proxy.id}"(`) === false),
      );
      if (missing.length > 0)
        throw new Error(`Not compiled yet: ${missing.map((proxy) => proxy.id).join(", ")}`);
      return compiled.join("\n");
    },
    { timeout: 20000, interval: 200 },
  );
}
function startReader(options: {
  projectRoot: string;
  port?: number;
  open?: boolean;
  diagnostic?: (message: string) => void;
}) {
  const { projectRoot, ...rest } = options;
  return startProjectReader({ input: readerInput(projectRoot), ...rest });
}
describe("foreground reader server", () => {
  it("reports a real occupied port with a recovery hint and no vendor stack", async () => {
    const root = await fixture();
    const listener = createServer();
    await new Promise<void>((resolve, reject) => {
      listener.once("error", reject);
      listener.listen(0, "127.0.0.1", () => resolve());
    });
    try {
      const address = listener.address();
      if (address === null || typeof address === "string")
        throw new Error("Expected a TCP address");
      const diagnostics: string[] = [];
      await expect(
        startReader({
          projectRoot: root,
          port: address.port,
          open: false,
          diagnostic: (text) => diagnostics.push(text),
        }),
      ).rejects.toMatchObject({
        _tag: "ReaderEngineStartError",
        kind: "port-in-use",
        port: address.port,
        message: expect.stringContaining(`Reader port ${address.port} is already in use.`),
      });
      expect(diagnostics.join("")).not.toMatch(/\[rsbuild:server\]|at getPort|error:|Error:/);
      expect(listener.listening).toBe(true);
    } finally {
      await new Promise<void>((resolve, reject) =>
        listener.close((error) => (error === undefined ? resolve() : reject(error))),
      );
    }
  });

  it("reloads inline settings, switches to linked YAML, and recovers from invalid saved settings", async () => {
    const root = await fixture();
    const path = join(root, "tack.yaml");
    const save = (reader: unknown) =>
      writeFile(path, stringify({ version: 1, docs: [{ name: "docs", path: "pages", reader }] }));
    await save({ content: [{ root: "pages", exclude: ["hidden.md"] }] });
    await writeFile(join(root, "pages", "hidden.md"), "# Hidden\n");
    const fixtureInput = readerInput(root);
    const input = {
      ...fixtureInput,
      resources: fixtureInput.resources.map((resource) => ({
        ...resource,
        directoryPath: join(root, "pages"),
        readerConfig: { kind: "source" as const, path },
      })),
    };
    const server = await startProjectReader({
      input,
      port: 0,
      open: false,
      diagnostic: () => undefined,
    });
    try {
      const healthy = await published(server.url);
      expect(titles(healthy.corpus)).toEqual(["Local reader"]);
      expect(healthy.status.error).toBe("");
      await save({ components: { module: "missing.tsx" } });
      // The reloaded corpus is published with the unavailable resource in its boot payload, so
      // the status only moves to its revision and reports no failure.
      const broken = await published(server.url);
      expect(broken.corpus.revision).not.toBe(healthy.corpus.revision);
      expect(broken.corpus.issues).toHaveLength(1);
      expect(broken.status.error).toBe("");
      await writeFile(
        join(root, "reader.yaml"),
        "content:\n  - root: pages\n    exclude: [index.mdx]\n",
      );
      await save("reader.yaml");
      expect(titles((await published(server.url)).corpus)).toEqual(["Hidden"]);
      await writeFile(
        join(root, "reader.yaml"),
        "content:\n  - root: pages\n    exclude: [hidden.md]\n",
      );
      const recovered = await published(server.url);
      expect(titles(recovered.corpus)).toEqual(["Local reader"]);
      expect(recovered.corpus.complete).toBe(true);
      expect(recovered.status.error).toBe("");
    } finally {
      await server.close();
    }
  }, 45000);

  it("reloads for each save made as soon as the previous reload is served", async () => {
    const root = await fixture();
    const server = await startReader({
      projectRoot: root,
      port: 0,
      open: false,
      diagnostic: () => undefined,
    });
    try {
      // The dev server compiles the saved page each time, opening and closing its own watchers.
      for (const title of ["First save", "Second save", "Third save", "Fourth save"]) {
        await writeFile(
          join(root, "pages", "index.mdx"),
          `---\ntitle: ${title}\n---\n# ${title}\n`,
        );
        expect(titles((await published(server.url)).corpus)).toEqual([title]);
      }
    } finally {
      await server.close();
    }
  }, 60000);

  it("sends an open reader its revision, then the pages each save changed", async () => {
    const root = await fixture();
    const server = await startReader({
      projectRoot: root,
      port: 0,
      open: false,
      diagnostic: () => undefined,
    });
    const events = readerEvents(server.url);
    try {
      expect(await events.status).toBe(200);
      const hello = await events.next();
      expect(hello).toEqual({ event: "hello", data: (await status(server.url)).revision });

      const page = join(await realpath(root), "pages", "index.mdx");
      await writeFile(page, "---\ntitle: Saved again\n---\n# Saved again\n");
      const edit = await events.next();
      expect(edit.event).toBe("delta");
      const edited: unknown = JSON.parse(edit.data);
      // An edit keeps every page in its place: the delta leaves the order out.
      expect(edited).toMatchObject({
        since: hello.data,
        pages: [{ path: page, title: "Saved again" }],
      });
      expect(edited).not.toHaveProperty("order");

      const added = join(await realpath(root), "pages", "added.mdx");
      await writeFile(added, "---\ntitle: Added\n---\n# Added\n");
      const addition: unknown = JSON.parse((await events.next()).data);
      expect(addition).toMatchObject({ pages: [{ path: added, title: "Added" }] });
      expect(addition).toHaveProperty("order", expect.arrayContaining([page, added]));
    } finally {
      events.close();
      await server.close();
    }
  }, 30000);

  it("serves live updates to 32 open readers and refuses the next one", async () => {
    const root = await fixture();
    const server = await startReader({
      projectRoot: root,
      port: 0,
      open: false,
      diagnostic: () => undefined,
    });
    const open = Array.from({ length: 32 }, () => readerEvents(server.url));
    try {
      expect(await Promise.all(open.map((events) => events.status))).toEqual(open.map(() => 200));
      await Promise.all(open.map((events) => events.next()));
      const refused = readerEvents(server.url);
      expect(await refused.status).toBe(503);
      refused.close();
    } finally {
      open.forEach((events) => events.close());
      await server.close();
    }
  }, 30000);
  it("recompiles source annotations after an imported data file changes", async () => {
    const root = await fixture();
    const dataPath = join(root, "pages", "data.ts");
    await writeFile(dataPath, 'export const data = [{ label: "Before", value: 1 }];\n');
    await writeFile(
      join(root, "pages", "index.mdx"),
      '---\ntitle: Imported data\n---\nimport { data } from "./data.ts";\n\n<Chart id="chart" title="Data" data={data} />\n',
    );
    let server = await startReader({
      projectRoot: root,
      port: 0,
      open: false,
      diagnostic: () => undefined,
    });
    const corpus = async () => (await fetch(server.url + "/__tack/corpus")).json();
    const compiledPage = () => compiledPages(server.url);
    try {
      const initial = await corpus();
      const first = initial.pages[0].blocks[0];
      expect(await compiledPage()).toContain(`version: "${first.version}"`);
      await server.close();
      await writeFile(dataPath, 'export const data = [{ label: "After", value: 2 }];\n');
      server = await startReader({
        projectRoot: root,
        port: 0,
        open: false,
        diagnostic: () => undefined,
      });
      await expect
        .poll(
          async () => {
            try {
              const current = await corpus();
              const block = current.pages[0].blocks[0];
              if (block.version === first.version) return false;
              return (await compiledPage()).includes(`version: "${block.version}"`);
            } catch {
              return false;
            }
          },
          { timeout: 12000, interval: 200 },
        )
        .toBe(true);
    } finally {
      await server.close();
    }
  }, 30000);

  it("publishes healthy resources when one page has invalid MDX", async () => {
    const root = await fixture();
    await writeFile(
      join(root, "pages", "index.mdx"),
      "---\ntitle: Invalid MDX\n---\n\n<Unclosed>\n",
    );
    const server = await startReader({
      projectRoot: root,
      port: 0,
      open: false,
      diagnostic: () => undefined,
    });
    try {
      const corpus = await (await fetch(server.url + "/__tack/corpus")).json();
      expect(corpus.pages).toEqual([]);
    } finally {
      await server.close();
    }
  });

  it("serves plain Markdown as Markdown while retaining authored literal text", async () => {
    const root = await fixture();
    await Promise.all([
      declare(root, { content: [{ root: "pages", include: ["*.md", "*.mdx"], exclude: [] }] }),
      writeFile(
        join(root, "pages", "literal.md"),
        '---\ndescription: Ordinary Markdown metadata\n---\n# Literal Markdown\n\nLiteral {name}, <placeholder>, and a < b.\n\n`{code}` and `<tag>` stay code.\n\n<div data-note="plain-html">Ordinary HTML</div>\n',
      ),
    ]);
    const server = await startReader({
      projectRoot: root,
      port: 0,
      open: false,
      diagnostic: () => undefined,
    });
    try {
      const corpus = await (await fetch(server.url + "/__tack/corpus")).json();
      const literal = corpus.pages.find(
        (page: { relativePath: string }) => page.relativePath === "pages/literal.md",
      );
      expect(literal).toMatchObject({ title: "Literal Markdown", metadata: { tags: [] } });
      const compiled = await compiledPages(server.url);
      expect(compiled).toContain('"Literal {name}, "');
      expect(compiled).toContain('placeholder: "placeholder"');
      expect(compiled).toContain('", and a < b."');
      expect(compiled).toContain("{code}");
      expect(compiled).toContain("plain-html");
    } finally {
      await server.close();
    }
  }, 30000);

  it("bundles an MDX component with source-local data and assets from its owning resource", async () => {
    const alpha = await fixture();
    const beta = await fixture();
    await Promise.all([
      writeFile(join(beta, "pages", "label.ts"), 'export const label = "Beta source component";\n'),
      writeFile(join(beta, "pages", "badge.css"), ".badge { color: rebeccapurple; }\n"),
      writeFile(
        join(beta, "pages", "badge.tsx"),
        'import "./badge.css";\nimport { label } from "./label.ts";\nexport default () => <strong className="badge" data-source-beta>{label}</strong>;\n',
      ),
      writeFile(
        join(beta, "pages", "index.mdx"),
        '---\ntitle: Beta document\n---\nimport Badge from "./badge.tsx"\n\n<Badge />\n',
      ),
    ]);
    const server = await startProjectReader({
      input: {
        project: { name: "Reader fixture", root: alpha },
        resources: [
          {
            sourceRegistrationId: "alpha-source",

            name: "docs",
            sourcePath: alpha,
            directoryPath: alpha,
            readerConfig: { kind: "source", path: "tack.yaml" },
          },
          {
            sourceRegistrationId: "beta-source",

            name: "docs",
            sourcePath: beta,
            directoryPath: beta,
            readerConfig: { kind: "source", path: "tack.yaml" },
          },
        ],
        issues: [],
      },
      port: 0,
      open: false,
      diagnostic: () => undefined,
    });
    try {
      const corpus = await (await fetch(server.url + "/__tack/corpus")).json();
      expect(corpus.pages).toMatchObject([
        { resource: { sourceRegistrationId: "alpha-source", name: "docs" } },
        { resource: { sourceRegistrationId: "beta-source", name: "docs" } },
      ]);
      const compiled = await compiledPages(server.url);
      expect(compiled).toContain("Beta source component");
      expect(compiled).toContain("data-source-beta");
    } finally {
      await server.close();
    }
  }, 30000);

  it("bundles a source component that imports the reader's components from @tackup/docs", async () => {
    const root = await fixture();
    await Promise.all([
      writeFile(
        join(root, "pages", "state.tsx"),
        'import { Icon } from "@tackup/docs";\nexport default () => <span data-source-state><Icon name="house" /></span>;\n',
      ),
      writeFile(
        join(root, "pages", "index.mdx"),
        '---\ntitle: Icon document\n---\nimport State from "./state.tsx"\n\n<State />\n',
      ),
    ]);
    const server = await startReader({ projectRoot: root, port: 0, open: false });
    try {
      const compiled = await compiledPages(server.url);
      expect(compiled).toContain("data-source-state");
      expect(compiled).not.toContain("Cannot find module '@tackup/docs'");
    } finally {
      await server.close();
    }
  }, 30000);

  it("keeps a healthy resource available when another declared source root is missing", async () => {
    const root = await fixture();
    const missing = join(root, "missing-source");
    const server = await startProjectReader({
      input: {
        project: { name: "Reader fixture", root },
        resources: [
          {
            sourceRegistrationId: "healthy-source",

            name: "docs",
            sourcePath: root,
            directoryPath: root,
            readerConfig: { kind: "source", path: "tack.yaml" },
          },
          {
            sourceRegistrationId: "missing-source",

            name: "docs",
            sourcePath: missing,
            directoryPath: join(missing, "docs"),
          },
        ],
        issues: [],
      },
      port: 0,
      open: false,
      diagnostic: () => undefined,
    });
    try {
      const corpus = await (await fetch(server.url + "/__tack/corpus")).json();
      expect(corpus.pages).toHaveLength(1);
      expect(corpus.issues).toMatchObject([
        { resource: { sourceRegistrationId: "missing-source", name: "docs" } },
      ]);
      expect(corpus.complete).toBe(false);
    } finally {
      await server.close();
    }
  }, 30000);

  it("carries backend-provided unavailable resources into the browser corpus and boot payload", async () => {
    const root = await fixture();
    const server = await startProjectReader({
      input: {
        ...readerInput(root),
        issues: [
          {
            resource: {
              sourceRegistrationId: "unattached-source",

              name: "notes",
            },
            sourcePath: "/sources/unattached",
            code: "attachment-missing",
            message: "The attached notes resource is unavailable.",
          },
        ],
      },
      port: 0,
      open: false,
      diagnostic: () => undefined,
    });
    try {
      const corpus = await (await fetch(server.url + "/__tack/corpus")).json();
      expect(corpus.pages).toHaveLength(1);
      expect(corpus.complete).toBe(false);
      expect(corpus.issues).toMatchObject([
        {
          resource: { sourceRegistrationId: "unattached-source", name: "notes" },
          code: "attachment-missing",
        },
      ]);
      const boot = await (await fetch(server.url + "/__tack/boot")).json();
      expect(boot.issues).toMatchObject([
        { message: "The attached notes resource is unavailable." },
      ]);
    } finally {
      await server.close();
    }
  }, 30000);

  it("reports a missing dependency of a source module as a resource issue", async () => {
    const root = await fixture();
    await writeFile(
      join(root, "custom.tsx"),
      'import Missing from "tack-reader-fixture-missing-library";\nexport const components = { Missing };\n',
    );
    await declare(root, { ...configuration, components: { module: "custom.tsx" } });
    const server = await startReader({
      projectRoot: root,
      port: 0,
      open: false,
      diagnostic: () => undefined,
    });
    try {
      const corpus = await (await fetch(server.url + "/__tack/corpus")).json();
      expect(corpus.error).toContain('Could not resolve "tack-reader-fixture-missing-library"');
    } finally {
      await server.close();
    }
  }, 30000);

  it("starts the healthy project shell when a source module throws during browser initialization", async () => {
    const root = await fixture();
    await Promise.all([
      writeFile(
        join(root, "custom.tsx"),
        'throw new Error("Source module initialization failed");\n',
      ),
      declare(root, { ...configuration, components: { module: "custom.tsx" } }),
    ]);
    const server = await startReader({
      projectRoot: root,
      port: 0,
      open: false,
      diagnostic: () => undefined,
    });
    try {
      const corpus = await (await fetch(server.url + "/__tack/corpus")).json();
      expect(corpus.pages).toHaveLength(1);
      expect(corpus.issues).toEqual([]);
      // The source module is lazy-loaded on its own: the shell and the corpus load without it.
      const boot = await (await fetch(server.url + "/__tack/boot")).json();
      expect(boot.pages).toHaveLength(1);
      expect(await compiledPages(server.url)).toContain("Source module initialization failed");
    } finally {
      await server.close();
    }
  }, 30000);

  it("rejects unknown actions, invalid copy requests, stale blocks and undeclared editor paths", async () => {
    const root = await fixture();
    const server = await startReader({
      projectRoot: root,
      port: 0,
      open: false,
      diagnostic: () => undefined,
    });
    try {
      const initial = await (await fetch(server.url + "/__tack/corpus")).json();
      const post = (action: string, body: unknown) =>
        fetch(server.url + "/__tack/" + action, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Tack-Token": initial.token },
          body: JSON.stringify(body),
        });
      expect((await post("unknown", {})).status).toBe(404);
      expect((await post("copy", { blocks: [] })).status).toBe(409);
      const block = initial.pages[0].blocks[1];
      const stale = await post("copy", { blocks: [{ id: block.id, version: "outdated" }] });
      expect(stale.status).toBe(409);
      expect(await stale.json()).toMatchObject({
        error: expect.stringContaining("Source changed"),
      });
      expect((await post("editor", { path: "/outside/undeclared.mdx" })).status).toBe(409);
      const editor = await post("editor", { path: initial.pages[0].path, line: 6 });
      expect(await editor.json()).toMatchObject({
        url: expect.stringMatching(/^vscode:\/\/file.*index\.mdx:6$/),
      });
    } finally {
      await server.close();
    }
  }, 30000);

  it("reports a saved page it cannot parse and restores the resource after repair", async () => {
    const root = await fixture();
    const server = await startReader({
      projectRoot: root,
      port: 0,
      open: false,
      diagnostic: () => undefined,
    });
    const corpus = async () => {
      try {
        return await (await fetch(server.url + "/__tack/corpus")).json();
      } catch {
        return undefined;
      }
    };
    try {
      await writeFile(join(root, "pages", "index.mdx"), "---\ntitle: Broken\n---\n<Broken\n");
      // One poll observes one response: a separate read after the issue appears could fail,
      // and the corpus would then be undefined.
      await expect
        .poll(
          async () => {
            const value = await corpus();
            return { issue: value?.issues?.[0]?.message ?? "", pages: value?.pages };
          },
          { timeout: 15000, interval: 150 },
        )
        .toMatchObject({ issue: expect.stringContaining("cannot parse authored MDX"), pages: [] });
      await writeFile(
        join(root, "pages", "index.mdx"),
        "---\ntitle: Recovered reader\n---\n# Recovered reader\n",
      );
      await expect
        .poll(
          async () => {
            const value = await corpus();
            return value?.error === "" ? value.pages[0].title : undefined;
          },
          { timeout: 15000, interval: 150 },
        )
        .toBe("Recovered reader");
      await writeFile(
        join(root, "pages", "second.mdx"),
        "---\ntitle: Added page\n---\n# Added page\n",
      );
      await expect
        .poll(async () => (await corpus())?.pages.map((page: { route: string }) => page.route), {
          timeout: 15000,
          interval: 150,
        })
        .toContain("/docs/reader-fixture/docs/pages/second");
      await rm(join(root, "pages", "second.mdx"));
      await expect
        .poll(async () => (await corpus())?.pages.length, { timeout: 15000, interval: 150 })
        .toBe(1);
    } finally {
      await server.close();
    }
  }, 30000);
  it("ends the engine and removes its generated folder when the start is interrupted", async () => {
    const root = await fixture();
    const cache = await testFolder();
    const fiber = Effect.runFork(
      Effect.scoped(
        startScopedReader({
          input: readerInput(root),
          cacheDirectory: cache,
          port: 0,
          open: false,
          diagnostic: () => undefined,
        }),
      ),
    );
    await vi.waitFor(
      async () => expect(await readFile(join(cache, "generated", "index.tsx"))).toBeDefined(),
      {
        timeout: 20000,
        interval: 50,
      },
    );
    await Effect.runPromise(Fiber.interrupt(fiber));
    await expect(readFile(join(cache, "generated", "index.tsx"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  }, 30000);
  it("waits for complete shutdown on every concurrent close call", async () => {
    const root = await fixture();
    const server = await startReader({
      projectRoot: root,
      port: 0,
      open: false,
      diagnostic: () => undefined,
    });
    let exited = false;
    void server.closed.then(() => {
      exited = true;
    });
    const first = server.close();
    try {
      await server.close();
      expect(exited).toBe(true);
      await expect(fetch(server.url)).rejects.toThrow();
    } finally {
      await first;
    }
  }, 30000);
  it("reports a missing source configuration without rejecting healthy server startup", async () => {
    const root = await testFolder();
    const server = await startReader({ projectRoot: root, port: 0, open: false });
    try {
      expect((await (await fetch(server.url + "/__tack/corpus")).json()).error).toContain(
        "tack.yaml",
      );
    } finally {
      await server.close();
    }
  });
  it("serves explicit MDX, validates copying, reloads saved edits, and releases its port", async () => {
    const root = await fixture();
    const diagnostics: string[] = [];
    const server = await startReader({
      projectRoot: root,
      port: 0,
      open: false,
      diagnostic: (message) => diagnostics.push(message),
    });
    try {
      const response = await fetch(server.url + "/__tack/corpus");
      expect(response.status).toBe(200);
      const initial = await response.json();
      expect(initial.pages).toHaveLength(1);
      expect(initial.pages[0].title).toBe("Local reader");
      const html = await fetch(server.url);
      expect(await html.text()).toContain('<div id="root">');
      // The hot-update socket refuses another site's page, as the routes do; the reader's own
      // origin reaches Rsbuild, which closes this socket for its missing token.
      expect(await socketUpgrade(server.url, "https://example.com")).toBe(403);
      expect(await socketUpgrade(server.url, new URL(server.url).origin)).toBe("closed");
      const block = initial.pages[0].blocks[1];
      const copied = await fetch(server.url + "/__tack/copy", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Tack-Token": initial.token },
        body: JSON.stringify({
          blocks: [{ id: block.id, version: block.version }],
          mode: "reference",
        }),
      });
      expect(await copied.json()).toMatchObject({ text: expect.stringContaining("index.mdx:6-6") });
      const denied = await fetch(server.url + "/__tack/copy", { method: "POST", body: "{}" });
      expect(denied.status).toBe(403);
      const before = await status(server.url);
      // The fixture root is outside any git repository, so the status names no checkout.
      expect(before).toEqual({ revision: initial.revision, error: "", checkout: null });
      await writeFile(
        join(root, "pages", "index.mdx"),
        "---\ntitle: Edited reader\n---\n# Edited reader\n\nNew saved content.\n",
      );
      await expect
        .poll(
          async () => {
            try {
              const live = await fetch(server.url + "/__tack/corpus");
              return (await live.json()).pages[0].title;
            } catch {
              return "";
            }
          },
          { timeout: 15000, interval: 150 },
        )
        .toBe("Edited reader");
      // The browser learns of the edit from the status check once the rebuilt page is served.
      await expect
        .poll(async () => (await status(server.url).catch(() => before)).revision, {
          timeout: 15000,
          interval: 150,
        })
        .not.toBe(before.revision);
    } finally {
      await server.close();
    }
    await expect(fetch(server.url)).rejects.toThrow();
  }, 30000);
});

describe("reader render changes", () => {
  it("compiles an opaque repository layout again when it changes", async () => {
    const root = await fixture();
    const module = join(root, "custom.tsx");
    await writeFile(
      module,
      'export const layouts={default:({children})=><div data-example="before">{children}</div>};',
    );
    await declare(root, { ...configuration, layouts: { module: "custom.tsx" } });
    const server = await startReader({
      projectRoot: root,
      port: 0,
      open: false,
      diagnostic: () => undefined,
    });
    try {
      // The open reader takes the new layout as a hot update of its module.
      expect(await compiledPages(server.url)).toContain('"data-example": "before"');
      await writeFile(
        module,
        'export const layouts={default:({children})=><div data-example="after">{children}</div>};',
      );
      await expect
        .poll(async () => (await compiledPages(server.url)).includes('"data-example": "after"'), {
          timeout: 12000,
          interval: 200,
        })
        .toBe(true);
    } finally {
      await server.close();
    }
  }, 20000);
  it("skips alone a page with a bad import, and serves it once the import is repaired", async () => {
    const root = await fixture();
    const page = join(root, "pages", "bad.mdx");
    await writeFile(page, '# Bad\n\nimport { x } from "./gone.ts"\n');
    const server = await startReader({
      projectRoot: root,
      port: 0,
      open: false,
      diagnostic: () => undefined,
    });
    const statusOf = async () =>
      (await fetch(`${server.url}/docs/reader-fixture/docs/pages/bad`)).status;
    try {
      const boot = await (await fetch(server.url + "/__tack/boot")).json();
      expect(boot.pages).toHaveLength(1);
      expect(boot.issues).toMatchObject([
        {
          code: "document-load",
          path: page,
          message: expect.stringContaining(`${page}:3: imported source ./gone.ts cannot be read.`),
        },
      ]);
      // The shell loads at the skipped page's address and says why; no page is served there.
      expect(await statusOf()).toBe(404);

      await writeFile(join(root, "pages", "gone.ts"), "export const x = 1;\n");

      await expect.poll(statusOf, { timeout: 15000, interval: 150 }).toBe(200);
      expect((await published(server.url)).corpus.issues).toEqual([]);
    } finally {
      await server.close();
    }
  }, 30000);
  it("answers 404 with the reader shell at a route no page has, and 200 at every page", async () => {
    const root = await fixture();
    const server = await startReader({
      projectRoot: root,
      port: 0,
      open: false,
      diagnostic: () => undefined,
    });
    try {
      const boot: { pages: { route: string }[] } = await (
        await fetch(server.url + "/__tack/boot")
      ).json();
      const route = boot.pages[0]?.route ?? "";
      expect(route).toBe("/docs/reader-fixture/docs/pages/index");
      const shell = async (path: string, init?: RequestInit) => {
        const response = await fetch(server.url + path, init);
        return {
          status: response.status,
          root: (await response.text()).includes('<div id="root">'),
        };
      };
      for (const path of ["/", route, "/docs/reader-fixture/docs/pages/"])
        expect(await shell(path)).toEqual({ status: 200, root: true });
      for (const path of ["/handbook/oncall", "/docs/reader-fixture/docs/pages/missing"])
        expect(await shell(path)).toEqual({ status: 404, root: true });
      // A browser's navigation asks for HTML; a HEAD probe gets the same status.
      expect(await shell("/handbook/oncall", { headers: { Accept: "text/html" } })).toEqual({
        status: 404,
        root: true,
      });
      expect((await fetch(server.url + "/handbook/oncall", { method: "HEAD" })).status).toBe(404);
      expect((await fetch(server.url + "/static/js/index.js")).status).toBe(200);
    } finally {
      await server.close();
    }
  }, 20000);
  it("renders a reader route for a valid empty corpus", async () => {
    const root = await fixture();
    await rm(join(root, "pages", "index.mdx"));
    const server = await startReader({
      projectRoot: root,
      port: 0,
      open: false,
      diagnostic: () => undefined,
    });
    try {
      const index = await fetch(server.url);
      expect(index.status).toBe(200);
      expect(await index.text()).toContain('<div id="root">');
      const missing = await fetch(server.url + "/docs/any/page");
      expect(missing.status).toBe(404);
      expect(await missing.text()).toContain('<div id="root">');
      expect((await (await fetch(server.url + "/__tack/boot")).json()).pages).toEqual([]);
      expect((await (await fetch(server.url + "/__tack/corpus")).json()).pages).toEqual([]);
    } finally {
      await server.close();
    }
  }, 20000);
});
