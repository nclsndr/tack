import { expect, it } from "@effect/vitest";
import { Effect, Path } from "effect";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { profileFixture } from "#test/support/profile-fixture.ts";
import { inspectBundle, runBundleExport } from "../../src/features/profiles/bundle-export.ts";
import { registerSource } from "../../src/features/sources/source.ts";
import {
  agentText,
  bareSkillText,
  declare,
  hookText,
  seedSource,
} from "#test/support/source-tree.ts";
import { hostTack, withTackWorld } from "#test/support/tack-world.ts";

/** Exports tools:ci to a fresh file and reports whether it was written and the findings. */
const exportCi = (f: Effect.Success<typeof profileFixture>, name: string) =>
  Effect.gen(function* () {
    const output = f.path.join(f.root, `${name}.tar.gz`);
    const result = yield* runBundleExport(f.options, {
      reference: "tools:ci",
      output,
      apply: true,
    });
    return {
      output,
      exported: result.exported,
      written: yield* f.fs.exists(output),
      findings: result.plan.findings,
    };
  });

it.layer(LiveTestLayer)("bundle export findings", (test) => {
  test.effect(
    "an unreadable bundle-support declaration refuses the export, naming the source",
    () =>
      Effect.gen(function* () {
        const f = yield* profileFixture;
        yield* f.write(
          "source/tack.yaml",
          "version: 1\nname: tools\nskills: [{path: skills}]\nprofiles: [{name: ci, path: ci.yaml}]\nbundle-support: [{kind: skill, name: review}]\n",
        );
        expect(yield* exportCi(f, "support")).toMatchObject({
          exported: false,
          written: false,
          findings: [
            {
              code: "profile-bundle-incomplete",
              message:
                "tools: repair bundle-support entries (kind/name, complete: true, files, prerequisites, optional package: none).",
            },
          ],
        });
      }),
  );

  test.effect(
    "a script with a secret-looking prerequisite and no package facts is refused for both",
    () =>
      Effect.gen(function* () {
        const f = yield* profileFixture;
        yield* f.write(
          "source/tack.yaml",
          "version: 1\nname: tools\nscripts: [{name: pack, path: pack.ts, description: Pack}]\nprofiles: [{name: ci, path: ci.yaml}]\nbundle-support: [{kind: script, name: pack, complete: true, files: [], prerequisites: ['token: abc']}]\n",
        );
        yield* f.write("source/ci.yaml", "version: 1\nname: ci\nmembers: [tools:script:pack]\n");
        yield* f.write("source/pack.ts", "console.log('never run');\n");
        expect(yield* exportCi(f, "script")).toMatchObject({
          exported: false,
          written: false,
          findings: [
            {
              code: "profile-bundle-sensitive",
              message: "pack: prerequisites must describe setup without secret values.",
            },
            {
              code: "profile-bundle-incomplete",
              message:
                "pack: include package.json and lock information, or explicitly declare package: none for a self-contained script.",
            },
          ],
        });
      }),
  );

  test.effect(
    "an agent and docs with a reader file export together, once the reader settings parse",
    () =>
      Effect.gen(function* () {
        const f = yield* profileFixture;
        yield* f.write(
          "source/tack.yaml",
          "version: 1\nname: tools\nagents: [{path: agents}]\ndocs: [{name: guide, path: docs, reader: guide.reader.yaml}]\nprofiles: [{name: ci, path: ci.yaml}]\nbundle-support: [{kind: docs, name: guide, complete: true, files: [], prerequisites: []}]\n",
        );
        yield* f.write(
          "source/ci.yaml",
          "version: 1\nname: ci\nmembers: [tools:agent:lint, tools:docs:guide]\n",
        );
        yield* f.write(
          "source/agents/lint.md",
          "---\nname: lint\ndescription: Lint\n---\nLint it.\n",
        );
        yield* f.write("source/docs/guide.md", "# Guide\n");
        yield* f.write("source/guide.reader.yaml", "title: [broken\n");
        expect(yield* exportCi(f, "broken-reader")).toMatchObject({
          exported: false,
          written: false,
          findings: [
            {
              code: "profile-bundle-incomplete",
              message: "Repair data-only reader settings at guide.reader.yaml.",
            },
          ],
        });
        yield* f.write("source/guide.reader.yaml", "title: Guide\n");
        const repaired = yield* exportCi(f, "reader");
        expect(repaired).toMatchObject({ exported: true, written: true, findings: [] });
        const archive = yield* inspectBundle(repaired.output);
        expect(archive.manifest.files.map((file) => file.path)).toEqual([
          "sources/source-0/agents",
          "sources/source-0/agents/lint.md",
          "sources/source-0/ci.yaml",
          "sources/source-0/docs",
          "sources/source-0/docs/guide.md",
          "sources/source-0/guide.reader.yaml",
          "sources/source-0/tack.yaml",
        ]);
        expect(
          archive.manifest.sources[0]?.resources.map((resource) => [resource.kind, resource.name]),
        ).toEqual([
          ["agent", "lint"],
          ["docs", "guide"],
        ]);
      }),
  );

  test.effect("an invalid docs entry refuses the export of another, as source check words it", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const beside = path.dirname(world.sourceDirectory);
        const papers = yield* seedSource(path.join(beside, "papers"), {
          "tack.yaml": declare(
            "papers",
            "docs: [{name: guide, path: guide}, {name: faq, path: faq}, {path: more}]",
            "profiles: [{name: ci, path: ci.yaml}]",
            `bundle-support: [${["guide", "faq"]
              .map(
                (name) =>
                  `{kind: docs, name: ${name}, complete: true, files: [], prerequisites: []}`,
              )
              .join(", ")}]`,
          ),
          "ci.yaml": "version: 1\nname: ci\nmembers: [papers:docs:guide, papers:docs:faq]\n",
          "guide/index.md": "# Guide\n",
          "faq/index.md": "# FAQ\n",
          "more/index.md": "# More\n",
        });
        yield* registerSource(world.options, { sourcePath: papers });
        const reason = 'Missing key\n  at ["name"]';
        const checked = yield* hostTack(world, ["source", "check", papers]);
        expect(decodeEnvelope(checked.stdout).result).toMatchObject({
          findings: [{ code: "declaration-invalid", message: reason }],
        });

        const file = path.join(beside, "papers.tar.gz");
        const run = yield* hostTack(world, ["bundle", "export", "papers:ci", file, "--apply"]);
        expect(run.exitCode).toBe(1);
        const envelope = decodeEnvelope(run.stdout);
        expect(envelope).toMatchObject({ classification: "domain", applied: null });
        expect(envelope.plan).toMatchObject({
          refused: true,
          findings: [
            {
              code: "declaration-invalid",
              message: `papers: repair the docs entry of tack.yaml that \`tack source check\` names. ${reason}`,
            },
          ],
        });
      }),
    ),
  );

  test.effect("an agent or a hook exports with its file and an entry of its own kind", () =>
    Effect.gen(function* () {
      for (const { kind, key, file, text } of [
        { kind: "agent", key: "agents", file: "agents/reviewer.md", text: agentText("reviewer") },
        { kind: "hook", key: "hooks", file: "hooks/reviewer.json", text: hookText("review") },
      ]) {
        const f = yield* profileFixture;
        yield* f.write(
          "source/tack.yaml",
          `version: 1\nname: tools\n${key}: [{path: ${key}}]\nprofiles: [{name: ci, path: ci.yaml}]\n`,
        );
        yield* f.write(
          "source/ci.yaml",
          `version: 1\nname: ci\nmembers: [tools:${kind}:reviewer]\n`,
        );
        yield* f.write(`source/${file}`, text);
        const exported = yield* exportCi(f, kind);
        expect(exported, kind).toMatchObject({ exported: true, written: true, findings: [] });
        const archive = yield* inspectBundle(exported.output);
        expect(
          archive.manifest.sources[0]?.resources.map((resource) => [resource.kind, resource.name]),
        ).toEqual([[kind, "reviewer"]]);
        const declaration = archive.entries.find(
          (entry) => entry.path === "sources/source-0/tack.yaml",
        );
        expect(new TextDecoder().decode(declaration?.bytes)).toContain(`${key}:`);
        expect(archive.manifest.files.map((each) => each.path)).toContain(
          `sources/source-0/${file}`,
        );
      }
    }),
  );

  test.effect("a hook that names its folder exports with its scripts, or says why not", () =>
    Effect.gen(function* () {
      const f = yield* profileFixture;
      const hook = (command: string) => f.write("source/hooks/guard.json", hookText(command));
      const declareHook = (support: string) =>
        f.write(
          "source/tack.yaml",
          `version: 1\nname: tools\nhooks: [{path: hooks}]\nprofiles: [{name: ci, path: ci.yaml}]\n${support}`,
        );
      yield* f.write("source/ci.yaml", "version: 1\nname: ci\nmembers: [tools:hook:guard]\n");
      yield* f.write("source/hooks/lib.sh", "echo lib\n");
      const script = yield* f.write("source/hooks/check.sh", '. "$(dirname "$0")/lib.sh"\n');
      yield* f.fs.chmod(script, 0o755);
      yield* hook("cd ${TACK_HOOK_DIR}/.. && ${TACK_HOOK_DIR}/check.sh");
      yield* declareHook("");
      expect(yield* exportCi(f, "undeclared")).toMatchObject({
        exported: false,
        findings: [
          {
            code: "profile-bundle-incomplete",
            message: expect.stringMatching(/^hook guard has unknown support closure\./u),
          },
        ],
      });

      // The script its command names travels without being listed, and what the script reads is.
      yield* declareHook(
        "bundle-support: [{kind: hook, name: guard, complete: true, files: [hooks/lib.sh], prerequisites: []}]\n",
      );
      const exported = yield* exportCi(f, "declared");
      expect(exported).toMatchObject({ exported: true, findings: [] });
      const { entries } = yield* inspectBundle(exported.output);
      expect(
        entries.flatMap(({ kind, mode, path }) =>
          kind === "file" && path.includes("/hooks/") ? [[path, mode & 0o111]] : [],
        ),
      ).toEqual([
        ["sources/source-0/hooks/check.sh", 0o111],
        ["sources/source-0/hooks/guard.json", 0],
        ["sources/source-0/hooks/lib.sh", 0],
      ]);

      yield* hook("${TACK_HOOK_DIR}/gone.sh");
      expect(yield* exportCi(f, "missing")).toMatchObject({
        exported: false,
        findings: [
          {
            code: "profile-bundle-incomplete",
            message: expect.stringContaining("Required content hooks/gone.sh is"),
          },
        ],
      });
      yield* hook("${TACK_HOOK_DIR}/../../outside.sh");
      expect(yield* exportCi(f, "outside")).toMatchObject({
        exported: false,
        findings: [
          {
            code: "profile-bundle-invalid",
            message: "Unsafe relative bundle path: ../outside.sh",
          },
        ],
      });
    }),
  );

  test.effect(
    "a docs entry at . exports with its folder, without tool state or nested sources",
    () =>
      Effect.gen(function* () {
        const f = yield* profileFixture;
        yield* f.write(
          "notes/tack.yaml",
          "version: 1\nname: notes\ndocs: [{name: notes, path: ., reader: notes.reader.yaml}]\n",
        );
        yield* f.write("notes/notes.reader.yaml", "navigation: {archive: [archive]}\n");
        yield* f.write("notes/index.md", "# Notes\n");
        yield* f.write("notes/_partials/intro.md", "Intro\n");
        yield* f.write("notes/.obsidian/app.json", "{}");
        yield* f.write("notes/node_modules/pkg/index.js", "x");
        yield* f.write("notes/vendor/tack.yaml", "version: 1\nname: vendor\nskills: [{path: .}]\n");
        yield* f.write("notes/vendor/x.md", "# Vendored\n");
        yield* registerSource(f.options, { sourcePath: f.path.join(f.root, "notes") });
        yield* f.write(
          "source/tack.yaml",
          "version: 1\nname: tools\ndepends-on: [notes]\nskills: [{path: skills}]\nprofiles: [{name: ci, path: ci.yaml}]\n",
        );
        yield* f.write(
          "source/ci.yaml",
          "version: 1\nname: ci\nmembers: [tools:skill:style, notes:docs:notes]\n",
        );
        yield* f.write(
          "notes/tack.yaml",
          "version: 1\nname: notes\ndocs: [{name: notes, path: .}]\n",
        );
        expect(yield* exportCi(f, "plain-collection")).toMatchObject({ exported: true });
        yield* f.write(
          "notes/tack.yaml",
          "version: 1\nname: notes\ndocs: [{name: notes, path: ., reader: notes.reader.yaml}]\n",
        );
        const exported = yield* exportCi(f, "collection");
        expect(exported).toMatchObject({ exported: true, findings: [] });
        const archive = yield* inspectBundle(exported.output);
        const key = archive.manifest.sources.find((source) => source.name === "notes")?.key;
        const prefix = `sources/${key}/`;
        expect(
          archive.manifest.files
            .map((file) => file.path)
            .filter((file) => file.startsWith(prefix))
            .map((file) => file.slice(prefix.length)),
        ).toEqual([
          "_partials",
          "_partials/intro.md",
          "index.md",
          "notes.reader.yaml",
          "tack.yaml",
        ]);
        const declaration = archive.entries.find((entry) => entry.path === `${prefix}tack.yaml`);
        expect(new TextDecoder().decode(declaration?.bytes)).toBe(
          [
            "version: 1",
            "name: notes",
            "depends-on: []",
            "docs:",
            "  - name: notes",
            "    path: .",
            "    reader: notes.reader.yaml",
            "",
          ].join("\n"),
        );
      }),
  );

  test.effect("a source's declared name carries into its projection", () =>
    Effect.gen(function* () {
      const f = yield* profileFixture;
      yield* f.write(
        "source/tack.yaml",
        "version: 1\nname: source\nskills: [{path: skills}]\nprofiles: [{name: ci, path: ci.yaml}]\n",
      );
      // Its own edges follow the new name.
      yield* f.write(
        "source/skills/review/SKILL.md",
        bareSkillText("review", {
          description: "Review",
          tack: ["dependencies:", "  - source:skill:style"],
        }),
      );
      yield* f.write("source/ci.yaml", "version: 1\nname: ci\nmembers: [source:skill:review]\n");
      const output = f.path.join(f.root, "named.tar.gz");
      const result = yield* runBundleExport(f.options, {
        reference: "source:ci",
        output,
        apply: true,
      });
      expect(result.exported, JSON.stringify(result.plan.findings)).toBe(true);
      const archive = yield* inspectBundle(output);
      const declaration = archive.entries.find(
        (entry) => entry.path === "sources/source-0/tack.yaml",
      );
      expect(Bun.YAML.parse(new TextDecoder().decode(declaration?.bytes))).toHaveProperty(
        "name",
        "source",
      );
    }),
  );
});
