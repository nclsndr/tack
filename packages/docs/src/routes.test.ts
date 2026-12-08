import { checksOf } from "./source.test-support.ts";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { generatedCorpus } from "./generated-corpus.test-support.ts";
import { loadProjectCorpus } from "./project-corpus.ts";
import { slimBoot } from "./protocol/slim.ts";
import { readerBoot } from "./boot.ts";
import { readerEndpoints } from "./protocol/endpoints.ts";
import { acceptsOrigin, fromThisMachine, readerRoutes } from "./routes.ts";
import type { ReaderCheckout, ReaderProjectCorpus, ReaderProjectInput } from "./types.ts";

let input: ReaderProjectInput;
let corpus: ReaderProjectCorpus;

beforeAll(async () => {
  input = await generatedCorpus(6);
  corpus = await loadProjectCorpus(input);
});

function session(
  current: () => ReaderProjectCorpus = () => corpus,
  checkout?: () => Promise<ReaderCheckout | null>,
) {
  const load = vi.fn(async () => current());
  return {
    load,
    routes: readerRoutes({
      token: "session",
      load,
      ...(checkout === undefined ? {} : { checkout }),
    }),
  };
}

/** The boot the engine publishes for a corpus under a generation. */
const served = (loaded: ReaderProjectCorpus, generation: string) =>
  readerBoot({ checksOf, input, corpus: loaded, generation, token: "session", checkout: null });

function request(path: string, init: RequestInit = {}): Request {
  return new Request(new URL(path, "http://127.0.0.1:4173"), init);
}

const action = (path: string, body: string, token = "session") =>
  request(path, { method: "POST", headers: { "X-Tack-Token": token }, body });

describe("reader status route", () => {
  it("reports the revision the published boot carries, without computing it again", async () => {
    const { routes } = session();
    const boot = { ...served(corpus, "generation-one"), revision: "the-boot-revision" };

    expect(routes.publish(boot, "generation-one")).toBe("the-boot-revision");
    const response = await routes.handle(request("/__tack/status"));
    expect((await response.json()).revision).toBe("the-boot-revision");
  });

  it("answers with the published revision and a validator, without rebuilding the corpus", async () => {
    const { load, routes } = session();
    const revision = routes.publish(served(corpus, "generation-one"), "generation-one");
    const response = await routes.handle(request("/__tack/status"));
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(JSON.parse(body)).toEqual({ revision, error: "", checkout: null });
    expect(new TextEncoder().encode(body).byteLength).toBeLessThan(256);
    expect(response.headers.get("etag")).toMatch(/^".+"$/);
    expect(load).not.toHaveBeenCalled();
  });

  it("answers an unchanged check with an empty 304", async () => {
    const { routes } = session();
    routes.publish(served(corpus, "generation-one"), "generation-one");
    const first = await routes.handle(request("/__tack/status"));
    const validator = first.headers.get("etag") ?? "";
    const second = await routes.handle(
      request("/__tack/status", { headers: { "If-None-Match": validator } }),
    );

    expect(second.status).toBe(304);
    expect(await second.text()).toBe("");
    expect(second.headers.get("etag")).toBe(validator);
  });

  it("changes revision and validator when a rebuilt generation is published", async () => {
    const { routes } = session();
    routes.publish(served(corpus, "generation-one"), "generation-one");
    const before = await routes.handle(request("/__tack/status"));
    const next = routes.publish(served(corpus, "generation-two"), "generation-two");
    const after = await routes.handle(
      request("/__tack/status", { headers: { "If-None-Match": before.headers.get("etag") ?? "" } }),
    );

    expect(after.status).toBe(200);
    expect(await after.json()).toEqual({ revision: next, error: "", checkout: null });
    expect(after.headers.get("etag")).not.toBe(before.headers.get("etag"));
  });

  it("leaves the issues of a published generation to its boot payload", async () => {
    const broken = await generatedCorpus(2);
    await writeFile(join(broken.project.root, "docs", "bad.mdx"), "# Bad\n\n<Broken\n");
    const unhealthy = await loadProjectCorpus({
      ...broken,
      resources: [
        ...broken.resources,
        { ...broken.resources[0]!, name: "gone", directoryPath: join(broken.project.root, "gone") },
      ],
    });
    const { routes } = session(() => unhealthy);
    routes.publish(served(unhealthy, "generation-one"), "generation-one");
    const status: unknown = await (await routes.handle(request("/__tack/status"))).json();

    expect(unhealthy.issues.length).toBe(2);
    expect(status).toMatchObject({ error: "" });
  });

  it("re-reads the checkout on every check, so a branch switch reaches an idle reader", async () => {
    let checkout: ReaderCheckout | null = { kind: "branch", name: "main" };
    const { routes } = session(undefined, async () => checkout);
    const revision = routes.publish(served(corpus, "generation-one"), "generation-one");
    const before = await routes.handle(request("/__tack/status"));
    const validator = before.headers.get("etag") ?? "";
    checkout = { kind: "branch", name: "feat/billing-export" };
    const after = await routes.handle(
      request("/__tack/status", { headers: { "If-None-Match": validator } }),
    );
    checkout = null;
    const outside = await routes.handle(request("/__tack/status"));

    expect(await before.json()).toEqual({
      revision,
      error: "",
      checkout: { kind: "branch", name: "main" },
    });
    expect(after.status).toBe(200);
    expect(await after.json()).toMatchObject({
      checkout: { kind: "branch", name: "feat/billing-export" },
    });
    expect(after.headers.get("etag")).not.toBe(validator);
    expect(await outside.json()).toMatchObject({ checkout: null });
  });

  it("reports a failed rebuild on the generation still being served", async () => {
    const { routes } = session();
    const revision = routes.publish(served(corpus, "generation-one"), "generation-one");
    const before = await routes.handle(request("/__tack/status"));
    routes.fail("Compilation failed: bad.mdx");
    const after = await routes.handle(
      request("/__tack/status", { headers: { "If-None-Match": before.headers.get("etag") ?? "" } }),
    );

    expect(after.status).toBe(200);
    expect(await after.json()).toEqual({
      revision,
      error: "Compilation failed: bad.mdx",
      checkout: null,
    });
  });

  it("is not available before a generation is published", async () => {
    const { routes } = session();
    const response = await routes.handle(request("/__tack/status"));

    expect(response.status).toBe(503);
  });
});

describe("reader corpus routes", () => {
  it("serves the slim corpus of the published boot, without loading the corpus", async () => {
    const { load, routes } = session();
    const boot = served(corpus, "generation-one");
    routes.publish(boot, "generation-one");
    const response = await routes.handle(request(readerEndpoints.boot));

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual(JSON.parse(JSON.stringify(slimBoot(boot))));
    expect(load).not.toHaveBeenCalled();
  });

  it("serves one document whole by its path, and refuses a path the boot does not hold", async () => {
    const { routes } = session();
    routes.publish(served(corpus, "generation-one"), "generation-one");
    const document = corpus.documents[1]!;
    const path = (value: string) =>
      request(`${readerEndpoints.document}?path=${encodeURIComponent(value)}`);
    const found = await routes.handle(path(document.path));
    const missing = await routes.handle(path("/Users/ada/app/docs/missing.md"));
    const unnamed = await routes.handle(request(readerEndpoints.document));

    expect(await found.json()).toEqual(JSON.parse(JSON.stringify(document)));
    expect([missing.status, await missing.json()]).toEqual([404, { error: "No such document." }]);
    expect(unnamed.status).toBe(404);
  });

  it("serves every document's search text by path", async () => {
    const { routes } = session();
    routes.publish(served(corpus, "generation-one"), "generation-one");
    const body: unknown = await (await routes.handle(request(readerEndpoints.searchText))).json();

    expect(body).toEqual(
      Object.fromEntries(corpus.documents.map((document) => [document.path, document.searchText])),
    );
  });

  it.each([readerEndpoints.boot, readerEndpoints.document, readerEndpoints.searchText])(
    "answers %s with 503 before a corpus is published",
    async (path) => {
      const { routes } = session();
      expect((await routes.handle(request(path))).status).toBe(503);
    },
  );

  it("serves the corpus published last", async () => {
    const { routes } = session();
    routes.publish(served(corpus, "generation-one"), "generation-one");
    const renamed = {
      ...corpus,
      documents: corpus.documents.map((document) => ({ ...document, title: "Renamed" })),
    };
    routes.publish(served(renamed, "generation-one"), "generation-one");
    const body: unknown = await (await routes.handle(request(readerEndpoints.boot))).json();

    expect(body).toMatchObject({ documents: renamed.documents.map(() => ({ title: "Renamed" })) });
  });
});

describe("reader action routes", () => {
  it("reports a corpus failure that is not an Error as a conflict", async () => {
    const { routes } = session(() => {
      // oxlint-disable-next-line no-throw-literal -- Saved-source modules can throw any value.
      throw "Saved source unreadable";
    });
    const response = await routes.handle(request("/__tack/corpus"));

    expect([response.status, await response.json()]).toEqual([
      409,
      { error: "Saved source unreadable" },
    ]);
  });

  it("serves the full corpus diagnostic with the session token", async () => {
    const { routes } = session();
    const revision = routes.publish(served(corpus, "generation-one"), "generation-one");
    const body: unknown = await (await routes.handle(request("/__tack/corpus"))).json();

    expect(body).toMatchObject({ revision, token: "session", complete: true, error: "" });
  });

  it("joins every resource and document issue into the corpus diagnostic, one per line", async () => {
    const resource = { sourceRegistrationId: "generated", name: "notes" };
    const issues = [
      { resource, sourcePath: "/source", code: "resource-load", message: "First problem." },
      { resource, sourcePath: "/source", code: "document-load", message: "Second problem." },
    ];
    const { routes } = session(() => ({ ...corpus, issues, complete: false }));
    const body: unknown = await (await routes.handle(request("/__tack/corpus"))).json();

    expect(body).toMatchObject({ complete: false, error: "First problem.\nSecond problem." });
  });

  it("copies and opens declared blocks for a request carrying the session token", async () => {
    const { routes } = session();
    const revision = routes.publish(served(corpus, "generation-one"), "generation-one");
    const document = corpus.documents[0]!;
    const block = document.blocks[0]!;
    const copied = await routes.handle(
      action(
        "/__tack/copy",
        JSON.stringify({ blocks: [{ id: block.id, version: block.version }] }),
      ),
    );
    const opened = await routes.handle(
      action("/__tack/editor", JSON.stringify({ path: document.path, line: 2 })),
    );

    expect(await copied.json()).toMatchObject({ revision });
    expect(await opened.json()).toEqual({
      url: expect.stringMatching(/^vscode:\/\/file\/.+:2$/),
    });
  });

  it("refuses missing tokens, unknown actions, invalid input and oversized bodies", async () => {
    const { routes } = session();
    routes.publish(served(corpus, "generation-one"), "generation-one");
    const statuses = await Promise.all(
      [
        request("/__tack/copy", { method: "POST", body: "{}" }),
        action("/__tack/copy", "{}", "stale"),
        request("/__tack/copy", { headers: { "X-Tack-Token": "session" } }),
        action("/__tack/unknown", "{}"),
        action("/__tack/editor", JSON.stringify({ path: "/not/declared.md" })),
        action("/__tack/copy", "x".repeat(1_000_001)),
      ].map(async (sent) => {
        const response = await routes.handle(sent);
        const body: unknown = await response.json();
        return [response.status, body];
      }),
    );

    expect(statuses).toEqual([
      [403, { error: "A reader session token is required." }],
      [403, { error: "A reader session token is required." }],
      [403, { error: "A reader session token is required." }],
      [404, { error: "Unknown reader action." }],
      [409, { error: "Editor target must be a declared document." }],
      [409, { error: "Copy request is too large." }],
    ]);
  });
});

describe("the host a reader is reached by", () => {
  it.each([
    ["127.0.0.1:4173", 200],
    ["localhost:8080", 200],
    ["[::1]", 200],
    ["evil.example:4173", 403],
    ["127.0.0.1.evil.example", 403],
  ])("answers %s with %i, so another site's name cannot read the token", async (host, status) => {
    const { routes } = session();
    routes.publish(served(corpus, "generation-one"), "generation-one");
    const responses = await Promise.all(
      ["/__tack/corpus", readerEndpoints.boot, readerEndpoints.searchText].map((path) =>
        routes.handle(new Request(`http://127.0.0.1:4173${path}`, { headers: { host } })),
      ),
    );
    expect(responses.map((response) => response.status)).toEqual([status, status, status]);
  });

  it.each([
    ["127.0.0.1:4173", true],
    ["localhost", true],
    ["[::1]:80", true],
    ["evil.example", false],
    ["localhost.evil.example", false],
    ["", false],
  ])("reads %s as this machine: %s", (host, expected) => {
    expect(fromThisMachine(host)).toBe(expected);
  });

  it.each([
    ["no origin, as a same-origin page load sends", undefined, true],
    ["a reader page's origin", "http://127.0.0.1:4173", true],
    ["another site's origin", "https://evil.example", false],
    ["an opaque origin", "null", false],
  ])("lets %s reach the dev server: %s", (_case, origin, expected) => {
    expect(acceptsOrigin(origin)).toBe(expected);
  });
});

describe("reader review route", () => {
  const project = { name: "demo", root: "/Users/ada/app" };
  const note = (document: ReaderProjectCorpus["documents"][number], revision = "") =>
    JSON.stringify({
      page: document.path,
      revision,
      url: "http://127.0.0.1:4173/",
      comments: [],
      answers: [],
      note: "Looks good.",
    });

  it("saves a review in the session's review folder and reports it", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tack-review-route-"));
    const saved = vi.fn();
    const routes = readerRoutes({
      token: "session",
      load: async () => corpus,
      reviews: { directory, project, saved },
    });
    const response = await routes.handle(action("/__tack/review", note(corpus.documents[0]!)));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({ batch: expect.any(String), comments: 0, answers: 0 });
    expect(saved).toHaveBeenCalledWith(
      expect.objectContaining({ id: body.batch, note: "Looks good." }),
    );
    expect(await readdir(join(directory, "pending"))).toEqual([`${body.batch}.json`]);
    await rm(directory, { recursive: true, force: true });
  });

  it("keeps a page's drafts until its review is sent", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tack-review-route-"));
    const routes = readerRoutes({
      token: "session",
      load: async () => corpus,
      reviews: { directory, project },
    });
    const page = corpus.documents[0]!.path;
    const empty = { comments: [], answers: [], note: "" };
    const ask = async (body: object) =>
      (await routes.handle(action("/__tack/review/drafts", JSON.stringify(body)))).json();
    const send = async (revision: string) =>
      (await routes.handle(action("/__tack/review", note(corpus.documents[0]!, revision)))).json();
    const drafts = { ...empty, note: "Half" };
    const saved = await ask({ page, save: { revision: "", drafts } });
    expect(await ask({ page })).toEqual({ drafts, revision: saved.revision, saved: false });
    // Drafts another tab changed since are shown first, and nothing is sent.
    expect(await send("")).toEqual({ drafts, revision: saved.revision, saved: false });
    expect(await send(saved.revision)).toMatchObject({ batch: expect.any(String) });
    expect(await ask({ page })).toEqual({ drafts: empty, revision: "", saved: false });
    expect(await readdir(join(directory, "pending"))).toHaveLength(1);
    await rm(directory, { recursive: true, force: true });
  });

  it("saves one review when two readers of the project are sent it at once", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tack-review-route-"));
    const reader = () =>
      readerRoutes({ token: "session", load: async () => corpus, reviews: { directory, project } });
    const drafts = { comments: [], answers: [], note: "Looks good." };
    const page = corpus.documents[0]!.path;
    const saved = await reader().handle(
      action("/__tack/review/drafts", JSON.stringify({ page, save: { revision: "", drafts } })),
    );
    const { revision } = await saved.json();
    const answers = await Promise.all(
      [reader(), reader(), reader()].map(async (routes) =>
        (
          await routes.handle(action("/__tack/review", note(corpus.documents[0]!, revision)))
        ).json(),
      ),
    );
    expect(answers.filter(({ batch }) => batch !== undefined)).toHaveLength(1);
    expect(await readdir(join(directory, "pending"))).toHaveLength(1);
    await rm(directory, { recursive: true, force: true });
  });

  it("refuses a review in a session that takes none, and one too large to read", async () => {
    const { routes } = session();
    const withReviews = readerRoutes({
      token: "session",
      load: async () => corpus,
      reviews: { directory: "/Users/ada/never-written", project },
    });
    const refused = await routes.handle(action("/__tack/review", note(corpus.documents[0]!)));
    const drafts = await routes.handle(action("/__tack/review/drafts", "{}"));
    expect(drafts.status).toBe(404);
    const oversized = await withReviews.handle(action("/__tack/review", "x".repeat(4_000_001)));

    expect([refused.status, await refused.json()]).toEqual([
      404,
      { error: "This reader session takes no reviews." },
    ]);
    expect([oversized.status, await oversized.json()]).toEqual([
      409,
      { error: "Review is too large." },
    ]);
  });
});
