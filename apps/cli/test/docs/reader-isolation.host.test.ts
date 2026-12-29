import { expectPartial, expectSuccess } from "#test/support/envelope.ts";
import { writeUnder } from "#test/support/source-tree.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { hostTack, withTackWorld } from "#test/support/tack-world.ts";

const SearchResult = Schema.Struct({
  complete: Schema.Boolean,
  total: Schema.Number,
  hits: Schema.Array(Schema.Struct({ document: Schema.Struct({ relativePath: Schema.String }) })),
  issues: Schema.Array(
    Schema.Struct({
      code: Schema.String,
      message: Schema.String,
      path: Schema.optionalKey(Schema.String),
      resource: Schema.Struct({ name: Schema.String }),
    }),
  ),
  setup: Schema.optionalKey(Schema.Struct({ code: Schema.String, next: Schema.String })),
});
const decodeSearch = Schema.decodeUnknownSync(SearchResult);

const readerConfig = (content: string, components?: string) =>
  [
    "content:",
    `  - root: ${content}`,
    '    include: ["**/*.md", "**/*.mdx"]',
    "    exclude: []",
    ...(components === undefined ? [] : ["components:", `  module: ${components}`]),
    "",
  ].join("\n");

it.layer(LiveTestLayer)("reader isolation through the CLI host", (readerIt) => {
  readerIt.effect(
    "keeps healthy documents and resources searchable beside broken siblings and source modules",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const source = fixture.sourceDirectory;
          const write = writeUnder(source);
          yield* write(
            "tack.yaml",
            [
              "version: 1",
              "name: source",
              "skills:",
              "  - path: skills",
              "docs:",
              "  - name: guides",
              "    path: guides",
              "    reader: guides.reader.yaml",
              "  - name: broken",
              "    path: broken",
              "    reader: broken.reader.yaml",
              "  - name: styled",
              "    path: styled",
              "    reader: styled.reader.yaml",
              "  - name: healthy",
              "    path: healthy",
              "",
            ].join("\n"),
          );
          yield* write("guides.reader.yaml", readerConfig("guides"));
          // A source module that does not compile leaves only its resource unavailable.
          yield* write("styled.reader.yaml", readerConfig("styled", "components.tsx"));
          yield* write("components.tsx", "export const components = {{{ not valid\n");
          yield* write("styled/hidden.md", "# Hidden\n\nuniqueneedle styled\n");
          yield* write("guides/one.md", "# One\n\nuniqueneedle in one\n");
          yield* write("guides/two.md", "# Two\n\nuniqueneedle in two\n");
          yield* write("guides/three.mdx", "# Three\n\nuniqueneedle in three\n");
          yield* write("guides/bad-one.mdx", "# Bad\n\n<Unclosed>\n");
          yield* write("guides/bad-two.mdx", 'import Gone from "./missing.mdx"\n\n<Gone />\n');
          yield* write(
            "guides/bad-three.mdx",
            'import { x } from "tack-missing-package"\n\nuniqueneedle in bad three {x}\n',
          );
          // One broken reader configuration leaves only that resource unavailable.
          yield* write("broken.reader.yaml", "version: 1\ncontent: [unterminated\n");
          yield* write("broken/hidden.md", "# Hidden\n\nuniqueneedle hidden\n");
          yield* write("healthy/visible.md", "# Visible\n\nuniqueneedle visible\n");
          for (const name of ["guides", "broken", "styled", "healthy"]) {
            expectSuccess(
              yield* hostTack(fixture, ["docs", "attach", name, "--project", "workspace"]),
            );
          }

          const search = expectPartial(
            yield* hostTack(fixture, [
              "docs",
              "search",
              "uniqueneedle",
              "--project",
              "workspace",
              "--limit",
              "20",
            ]),
          );
          const result = decodeSearch(search.result);
          expect(result.complete).toBe(false);
          expect(result.hits.map((hit) => hit.document.relativePath).sort()).toEqual([
            "one.md",
            "three.mdx",
            "two.md",
            "visible.md",
          ]);
          const documentIssues = result.issues.filter((issue) => issue.code === "document-load");
          expect(documentIssues.map((issue) => path.basename(issue.path ?? "")).sort()).toEqual([
            "bad-one.mdx",
            "bad-three.mdx",
            "bad-two.mdx",
          ]);
          for (const issue of documentIssues) expect(issue.message).toContain(issue.path);
          const resourceIssues = result.issues.filter((issue) => issue.code === "resource-load");
          expect(resourceIssues.map((issue) => issue.resource.name)).toEqual(["broken", "styled"]);
          expect(resourceIssues[0]?.message).not.toContain("at line");
          expect(resourceIssues[1]?.message).toContain("components.tsx:1: ");

          const listed = expectPartial(
            yield* hostTack(fixture, ["docs", "list", "--project", "workspace"]),
          );
          expect(listed.result).toMatchObject({ complete: false, documents: 4 });
        }),
      ),
  );

  readerIt.effect("reports an empty setup as incomplete with a valid attach step", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* fileSystem.makeDirectory(path.join(fixture.sourceDirectory, "notes"), {
          recursive: true,
        });
        yield* fileSystem.writeFileString(
          path.join(fixture.sourceDirectory, "tack.yaml"),
          "version: 1\nname: source\nskills:\n  - path: skills\ndocs:\n  - name: notes\n    path: notes\n",
        );
        const search = expectPartial(
          yield* hostTack(fixture, ["docs", "search", "anything", "--project", "workspace"]),
        );
        const result = decodeSearch(search.result);
        expect(result).toMatchObject({ complete: false, total: 0, hits: [] });
        expect(result.setup?.code).toBe("no-docs-attached");
        const next = result.setup?.next ?? "";
        expect(next).toBe("tack docs attach notes --project workspace");
        // The suggested step is valid as written.
        const [, ...args] = next.split(" ");
        expectSuccess(yield* hostTack(fixture, args));
        const attached = expectSuccess(
          yield* hostTack(fixture, ["docs", "list", "--project", "workspace"]),
        );
        expect(attached.result).toMatchObject({ complete: true, documents: 0 });
        expect(attached.result).not.toHaveProperty("setup");
      }),
    ),
  );
});
