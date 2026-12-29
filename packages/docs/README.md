# @tackup/docs

`@tackup/docs` renders and searches the docs resources attached to one Tack project: it is the
reader that `tack docs serve` runs and the search behind `tack docs search`, published under the
same name. The user docs are [Docs and the reader](https://tackup.dev/docs/reference/docs); the
built-in `write-reader-figures` skill teaches the figure and author components.

The CLI resolves the project, its sources and missing attachments, and passes one
`ReaderProjectInput` to both the browser server and the search loader, so they agree. A page's
route is `/docs/<sourceRegistrationId>/<name>/<resource-relative-path>`, extension removed.

## Run, build and test

```sh
bun run reader:example --port 43217   # serve examples/atlas with the real reader (default port 4317)
bun run --cwd packages/docs build
bun run --cwd packages/docs typecheck
bun --bun vitest run packages/docs
bun run icons:catalog                 # regenerate src/icons/catalog.generated.ts
bun run figures:reference             # regenerate the figure reference of the skill
```

[`examples/atlas`](examples/atlas) is a fake project whose docs exercise every part of the reader,
including a draft that does not compile and an unavailable resource.
[`examples/example.ts`](examples/example.ts) builds the input the CLI would pass, and
`examples/example.test.ts` keeps the set healthy: the expected pages, exactly its two deliberate
issues and every figure free of issues.

A serving session reuses each page whose files did not change since the last load. With
`TACK_READER_VERIFY=1` in its environment, the engine also analyses each reused page afresh
and logs any difference: a missed dependency shows there. Each load then costs a full analysis.

## Layout

| Path                                            | Holds                                                                                                      |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `src/visuals.tsx`                               | The package root, `@tackup/docs`: the components a page or source module imports                           |
| `src/server.ts`                                 | `@tackup/docs/server`: `startReader`, which runs the engine in its own process over `ReaderEngineRpcs`     |
| `src/search.ts`, `src/search-entry.ts`          | `@tackup/docs/search-core` (browser-safe matching, `resourceIdentity`) and `@tackup/docs/search` (loader)  |
| `src/corpus-effects.ts`, `src/corpus-errors.ts` | `@tackup/docs/corpus` and `@tackup/docs/errors`: loading saved docs and checking figures, as Effects       |
| `src/import-check.ts`                           | Whether the reader can load what a document or a source module imports; every corpus load applies it       |
| `src/figures/`                                  | The figure components and their frame; `reference.ts` holds the contracts the skill reference is made from |
| `src/icons/`                                    | The icon set: `catalog.generated.ts`, written from `curated.ts` and the installed `lucide-react`           |
| `src/authoring/`                                | `Callout`, `Tabs`, `Term`, `Question` and `check.ts`, which finds each component misuse by line            |
| `src/review*.ts(x)`                             | Review mode: comments, answers, drafts and sent reviews                                                    |
| `src/engine.ts`, `src/routes.ts`                | The engine process, and its live routes, such as `/__tack/status`, `/__tack/corpus` and `/__tack/review`   |
| `src/engine-*.ts`                               | The engine's page map, page stamps and process helpers                                                     |
| `src/corpus/`                                   | A session's analysed corpus: page facts, the loader and file store keeping them, the cache key             |
| `src/model/`                                    | The route rule: `pageRoute` gives a page's route and `pageAt` finds the page at one                        |
| `src/protocol/`                                 | The engine-browser wire format: every `/__tack/` path, the payload Schemas, the slim corpus and deltas     |
| `src/app/`                                      | The browser app: shell, History API router and page registry                                               |
| `src/failure.ts`                                | A failed compile told by file, saved line and cause, as the engine writes it and the reader shows it       |
| `src/host.ts`                                   | What the reader asks of its runtime, so the same code runs under Node and Bun                              |
| `examples/`                                     | The Atlas example and its test                                                                             |

`package.json` `exports` lists every entrypoint.

## Rules

- A test fails until `src/icons/catalog.generated.ts` matches `curated.ts` and `lucide-react`, so a
  Lucide upgrade that renames a curated icon fails until the list is fixed. Icon names must be plain
  strings: each published corpus bundles only the icons its pages name.
- The browser compiles the review modules from the published package, which ships no workspace
  package: they import other workspace packages for types only.
- `src/architecture.test.ts` holds each layer folder to the modules and packages it may load:
  `protocol/` loads no Node built-in and no React, so the engine and the browser share it, and only
  the modules the test lists load `app/`.
- The engine is one [Rsbuild](https://rsbuild.rs) app for the whole session: pages compile with
  Rspress's MDX loader and `src/markdown.ts`, each when first opened, and saved changes arrive as
  hot updates and server-sent events, so nothing reloads the window. While one opened page does not
  compile, no page updates: the reader says so by file and line, and says when updates resume.
- `startReader` is scoped: closing its scope ends the engine. A refused start fails with
  `ReaderEngineStartError`, whose `kind` is `configuration`, `port-in-use` or `engine`.
- Interactive parts use [Base UI](https://base-ui.com) styled with the reader's Tailwind tokens, and
  interface glyphs go through the `Glyph` wrapper in `src/glyph.tsx`.
