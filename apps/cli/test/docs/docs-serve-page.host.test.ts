import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { describe, expect, it } from "@effect/vitest";
import { Deferred, Effect, Fiber, Ref, Stdio, Stream } from "effect";
import { readerCacheDirectory } from "@tackup/extension-docs/docs-reader-cache";
import { Reader, type ReaderService } from "@tackup/extension-docs/services/reader";
import { ReaderCorpus } from "@tackup/extension-docs/services/reader-corpus";
import { withDocsWorld } from "#test/support/docs-world.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { captureStdio, runHost } from "#test/support/host-runner.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { runCli } from "../../src/cli/host/run.ts";
import { Git } from "../../src/services/git.ts";

const unusedGit = Git.of({
  resolveCommonDirectory: () => Effect.die("Serving must not discover project registrations."),
  ignoredOrTracked: () => Effect.die("Serving must not read ignore rules."),
  listWorktrees: () => Effect.die("Serving must not discover other worktrees."),
});

type StartRequest = Parameters<ReaderService["start"]>[0];

/** A reader that records what it was asked to start and serves on a fixed URL. */
const recordingReader = (requests: Ref.Ref<ReadonlyArray<StartRequest>>) =>
  Reader.of({
    start: (request) =>
      Ref.update(requests, (previous) => [...previous, request]).pipe(
        Effect.as({ url: "http://127.0.0.1:3000", closed: Effect.never, reviews: Stream.empty }),
      ),
  });

describe("tack docs serve --page", () => {
  it.live("reports and opens the page's own URL, also for a page that does not load yet", () =>
    withDocsWorld(({ root, source, sourceId }) =>
      Effect.gen(function* () {
        const state = join(root, "state");
        yield* runHost({
          args: ["--json", "--state-dir", state, "docs", "attach", "handbook", "--project", "demo"],
          git: unusedGit,
        });
        yield* Effect.promise(() =>
          writeFile(join(source, "knowledge", "draft.mdx"), "# Draft\n\n<Note>unclosed\n"),
        );
        // The live corpus, recording the reader cache each page lookup reads.
        const live = yield* ReaderCorpus;
        const caches = yield* Ref.make<ReadonlyArray<string | undefined>>([]);
        const corpus = ReaderCorpus.of({
          ...live,
          loadProject: (input, cacheDirectory) =>
            Ref.update(caches, (previous) => [...previous, cacheDirectory]).pipe(
              Effect.andThen(live.loadProject(input, cacheDirectory)),
            ),
        });
        const serve = Effect.fnUntraced(function* (page: string) {
          const requests = yield* Ref.make<ReadonlyArray<StartRequest>>([]);
          const ready = yield* Deferred.make<void>();
          const capture = yield* captureStdio(
            [
              "--json",
              "--state-dir",
              state,
              "docs",
              "serve",
              "--project",
              "demo",
              "--no-open",
              "--page",
              page,
            ],
            Deferred.succeed(ready, undefined),
          );
          const fiber = yield* runCli().pipe(
            Effect.provideService(Reader, recordingReader(requests)),
            Effect.provideService(ReaderCorpus, corpus),
            Effect.provideService(Stdio.Stdio, capture.stdio),
            Effect.provideService(Git, unusedGit),
            Effect.forkChild,
          );
          yield* Deferred.await(ready);
          const envelope = JSON.parse(yield* capture.stdout);
          yield* Fiber.interrupt(fiber);
          return { envelope, requests: yield* Ref.get(requests) };
        });

        const full = yield* serve("knowledge/hello.md");
        const route = `/docs/${sourceId}/handbook/hello`;
        expect(full.envelope).toMatchObject({
          classification: "success",
          result: { url: "http://127.0.0.1:3000", page: `http://127.0.0.1:3000${route}` },
        });
        expect(full.requests).toMatchObject([{ open: false, openPath: route }]);
        // The lookup reads the facts the project's reader cache keeps, before the session holds it.
        const [request] = full.requests;
        expect(yield* Ref.get(caches)).toEqual(
          request === undefined ? [] : [readerCacheDirectory(state, request.input.project)],
        );
        // The page's file works as well, and so does a page the reader cannot load yet.
        expect((yield* serve(join(source, "knowledge", "hello.md"))).requests).toMatchObject([
          { openPath: route },
        ]);
        expect((yield* serve("draft.mdx")).envelope).toMatchObject({
          result: { page: `http://127.0.0.1:3000/docs/${sourceId}/handbook/draft` },
        });
      }),
    ).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live("refuses a page that names none before the reader starts", () =>
    withDocsWorld(({ root }) =>
      Effect.gen(function* () {
        const state = join(root, "state");
        yield* runHost({
          args: ["--json", "--state-dir", state, "docs", "attach", "handbook", "--project", "demo"],
          git: unusedGit,
        });
        const requests = yield* Ref.make<ReadonlyArray<StartRequest>>([]);
        const { stdout } = yield* runHost({
          args: [
            "--json",
            "--state-dir",
            state,
            "docs",
            "serve",
            "--project",
            "demo",
            "--no-open",
            "--page",
            "gone.md",
          ],
          git: unusedGit,
        }).pipe(Effect.provideService(Reader, recordingReader(requests)));

        expect(decodeEnvelope(stdout)).toMatchObject({
          classification: "invalid-configuration",
          diagnostics: [
            { code: "docs-review-page", message: expect.stringContaining('"gone.md"') },
          ],
        });
        expect(yield* Ref.get(requests)).toEqual([]);
      }),
    ).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );
});
