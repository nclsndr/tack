import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Schema } from "effect";
import { runHost } from "#test/support/host-runner.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { profileFixture } from "#test/support/profile-fixture.ts";
import { bareSkillText, seedSource, profileSourceFiles } from "#test/support/source-tree.ts";
import { mutateStateFixture, placeSource } from "#test/support/state-fixture.ts";
import { registerSource } from "../../src/features/sources/source.ts";
import { ProfileLayerChangeSchema } from "../../src/features/profiles/profile-layer.ts";

/**
 * One project `ci` on the `codex` adapter. Its source `tools` declares profile `ci` with the opt-in
 * member `review`, which requires `style`; `style` and `notes` are selected by default.
 */
const fixture = Effect.gen(function* () {
  const f = yield* profileFixture;
  const stateFile = f.path.join(f.home, "state", "state.json");
  const tack = (...args: ReadonlyArray<string>) =>
    f
      .run(
        runHost({
          args: ["--state-dir", f.path.join(f.home, "state"), ...args],
          env: { HOME: f.home },
        }),
      )
      .pipe(Effect.map((result) => result.stdout));
  const json = (...args: ReadonlyArray<string>) =>
    tack(...args, "--json").pipe(Effect.map(decodeEnvelope));
  return { ...f, tack, json, stateBytes: Effect.suspend(() => f.fs.readFileString(stateFile)) };
});

type LayerFixture = Effect.Success<typeof fixture>;

/** Declares `profiles` in the fixture's source, in place of its own. */
const declareProfiles = (f: LayerFixture, ...profiles: ReadonlyArray<string>) =>
  f.write(
    "source/tack.yaml",
    `version: 1\nname: tools\nskills: [{path: skills}]\nprofiles: [${profiles.join(", ")}]\n`,
  );

const decodeChange = Schema.decodeUnknownSync(ProfileLayerChangeSchema);

/** The skill links a sync of the project plans to create and to remove. */
const plannedLinks = (plan: unknown) => {
  const found = Schema.decodeUnknownSync(
    Schema.Struct({
      resources: Schema.Struct({
        units: Schema.Array(
          Schema.Struct({
            actions: Schema.Array(
              Schema.Struct({
                _tag: Schema.String,
                destinationPath: Schema.optionalKey(Schema.String),
              }),
            ),
          }),
        ),
      }),
    }),
  )(plan);
  return found.resources.units.flatMap(({ actions }) =>
    actions.flatMap(({ _tag, destinationPath }) =>
      destinationPath === undefined ? [] : [`${_tag} ${destinationPath.split("/").at(-1)}`],
    ),
  );
};

it.layer(LiveTestLayer)("profile layers", (test) => {
  test.effect(
    "enables a profile at once, and disabling it restores the state and the sync plan",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        yield* f.tack("pick", "exclude", "tools:skill:notes", "--project", "ci");
        const before = yield* f.stateBytes;
        const planned = (yield* f.json("sync", "--project", "ci")).plan;

        const enabled = yield* f.json("profile", "enable", "tools:ci", "--project", "ci");
        expect(enabled.classification).toBe("success");
        expect(decodeChange(enabled.applied)).toMatchObject({
          enabled: true,
          changed: true,
          reference: "tools:ci",
          namespace: { _tag: "project", projectName: "ci" },
          members: [{ address: { name: "review" }, outcome: "added" }],
          picks: { include: 0, exclude: 1 },
        });
        expect(plannedLinks((yield* f.json("sync", "--project", "ci")).plan)).toContain(
          "link-create review",
        );
        const again = yield* f.stateBytes;
        expect(
          decodeChange((yield* f.json("profile", "enable", "tools:ci", "--project", "ci")).applied),
        ).toMatchObject({ enabled: true, changed: false });
        expect(yield* f.stateBytes).toBe(again);

        const disabled = yield* f.json("profile", "disable", "tools:ci", "--project", "ci");
        expect(decodeChange(disabled.applied)).toMatchObject({
          enabled: false,
          changed: true,
          members: [{ address: { name: "review" }, outcome: "removed" }],
        });
        expect(yield* f.stateBytes).toBe(before);
        expect((yield* f.json("sync", "--project", "ci")).plan).toEqual(planned);
      }),
  );

  test.effect("reads the profile file at every sync, so an edit reaches the next preview", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      yield* f.tack("pick", "exclude", "tools:skill:style", "--project", "ci");
      yield* f.tack("pick", "exclude", "tools:skill:notes", "--project", "ci");
      yield* f.write(
        "source/skills/deploy/SKILL.md",
        bareSkillText("deploy", { tack: ["activation: opt-in"] }),
      );
      yield* f.write(
        "source/skills/lint/SKILL.md",
        bareSkillText("lint", { tack: ["activation: opt-in"] }),
      );
      yield* f.write("source/ci.yaml", "version: 1\nname: ci\nmembers: [tools:skill:deploy]\n");
      yield* f.json("profile", "enable", "tools:ci", "--project", "ci");
      yield* f.json("sync", "--project", "ci", "--apply");

      yield* f.write("source/ci.yaml", "version: 1\nname: ci\nmembers: [tools:skill:lint]\n");
      expect(plannedLinks((yield* f.json("sync", "--project", "ci")).plan)).toEqual(
        expect.arrayContaining(["link-create lint", "link-remove deploy"]),
      );
    }),
  );

  test.effect("keeps the members that resolve and reports each layer it cannot fully read", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      yield* f.json("profile", "enable", "tools:ci", "--project", "ci");
      yield* f.write(
        "source/ci.yaml",
        "version: 1\nname: ci\nmembers: [tools:skill:review, tools:skill:gone]\n",
      );
      const partial = yield* f.json("sync", "--project", "ci");
      expect(partial.classification).toBe("partial");
      expect(plannedLinks(partial.plan)).toContain("link-create review");
      expect(partial.diagnostics).toContainEqual(
        expect.objectContaining({
          code: "profile-layer-unresolved",
          severity: "warning",
          message: expect.stringContaining(`tack profile check tools:ci`),
        }),
      );
      expect(JSON.stringify((yield* f.json("doctor")).result)).toContain(
        "Enabled profile tools:ci: Member tools:skill:gone is missing",
      );

      yield* f.write("source/ci.yaml", "version: 1\nname: ci\n");
      const unavailable = yield* f.json("status", "--project", "ci");
      expect(unavailable.result).toMatchObject({
        namespaces: [
          {
            layers: [
              {
                reference: "tools:ci",
                resolution: "unavailable",
                members: [],
                issues: [{ code: "profile-schema-invalid" }],
              },
            ],
          },
        ],
      });
      expect(unavailable.diagnostics.map(({ code }) => code)).toContain("profile-layer-unresolved");
      const doctor = yield* f.json("doctor");
      expect(doctor.result).toMatchObject({
        checks: expect.arrayContaining([
          expect.objectContaining({
            id: "profiles",
            outcome: "failed",
            message: expect.stringContaining("tools:ci"),
          }),
        ]),
      });

      // A source that is gone takes its layer's members with it, and the layer can still be disabled.
      yield* f.fs.remove(f.source, { recursive: true });
      const gone = yield* f.json("status", "--project", "ci");
      expect(gone.result).toMatchObject({
        namespaces: [{ layers: [{ issues: [{ code: "profile-source-unhealthy" }] }] }],
      });
      const disabled = yield* f.json("profile", "disable", `${f.sourceId}:ci`, "--project", "ci");
      expect(decodeChange(disabled.applied)).toMatchObject({ changed: true, members: [] });
      expect(yield* f.stateBytes).not.toContain("profileLayers");
    }),
  );

  test.effect("names your exclude and your include beside the layer members they decide", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      yield* f.write(
        "source/ci.yaml",
        "version: 1\nname: ci\nmembers: [tools:skill:review, tools:skill:notes, tools:skill:style]\n",
      );
      yield* f.tack("pick", "exclude", "tools:skill:notes", "--project", "ci");
      yield* f.tack("pick", "include", "tools:skill:review", "--project", "ci");
      const enabled = decodeChange(
        (yield* f.json("profile", "enable", "tools:ci", "--project", "ci")).applied,
      );
      expect(
        enabled.members.map(({ address, outcome, by }) => [address.name, outcome, by]),
      ).toEqual([
        ["review", "kept", "include"],
        ["notes", "excluded", undefined],
        ["style", "kept", "default"],
      ]);
      expect(enabled.redundantPicks.map(({ name }) => name)).toEqual(["review"]);

      const status = yield* f.json("status", "--project", "ci");
      expect(status.diagnostics).toContainEqual(
        expect.objectContaining({ code: "profile-layer-overridden", severity: "info" }),
      );
      const text = yield* f.tack("profile", "enable", "tools:ci", "--project", "ci");
      expect(text).toContain("notes");
      expect(text).toContain("kept out by your exclude");
      expect(text).toContain("tack pick remove tools:skill:review --project ci");
      expect(text).toContain("Your picks are unchanged: 1 include, 1 exclude.");
    }),
  );

  test.effect("reports members of two layers that share a name, naming both layers", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      const ops = f.path.join(f.root, "ops");
      yield* seedSource(
        ops,
        profileSourceFiles({
          "tack.yaml":
            "version: 1\nname: ops\nskills: [{path: skills}]\nprofiles: [{name: base, path: base.yaml}]\n",
          "base.yaml": "version: 1\nname: base\nmembers: [ops:skill:review]\n",
        }),
      );
      yield* registerSource(f.options, { sourcePath: ops });
      yield* f.json("profile", "enable", "tools:ci", "--project", "ci");
      yield* f.json("profile", "enable", "ops:base", "--project", "ci");
      const collided = yield* f.json("sync", "--project", "ci");
      const collision = collided.diagnostics.find(({ code }) => code === "selection-collision");
      expect(collision?.message).toContain(":base");
      expect(collision?.message).toContain(":ci");
      const view = yield* f.tack("sync", "--project", "ci");
      expect(view).toMatch(/\(profile\s+ops\/base\)/);
      expect(view).toMatch(/\(profile\s+tools\/ci\)/);
      expect(
        (yield* f.json("status", "--project", "ci")).diagnostics.find(
          ({ code }) => code === "selection-collision",
        )?.message,
      ).toContain(":base");

      yield* f.tack("pick", "include", "ops:skill:review", "--project", "ci");
      expect(
        (yield* f.json("sync", "--project", "ci")).diagnostics.map(({ code }) => code),
      ).not.toContain("selection-collision");
    }),
  );

  test.effect("mounts the docs members of a project layer and needs a project for them", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      const fs = yield* FileSystem.FileSystem;
      yield* f.write(
        "source/tack.yaml",
        "version: 1\nname: tools\nskills: [{path: skills}]\nscripts: [{name: run, path: run.ts, description: Run it}]\ndocs: [{name: guide, path: docs}]\nprofiles: [{name: ci, path: ci.yaml}]\n",
      );
      yield* f.write("source/run.ts", "export default {};\n");
      yield* f.write("source/docs/index.md", "# Guide\n");
      yield* f.write(
        "source/ci.yaml",
        "version: 1\nname: ci\nmembers: [tools:skill:review, tools:docs:guide, tools:script:run]\n",
      );
      const enabled = yield* f.json("profile", "enable", "tools:ci", "--project", "ci");
      expect(
        decodeChange(enabled.applied).members.map(({ address, outcome }) => [
          address.name,
          outcome,
        ]),
      ).toEqual([
        ["review", "added"],
        ["guide", "added"],
        ["run", "by-reference"],
      ]);
      const sync = yield* f.json("sync", "--project", "ci", "--apply");
      expect(sync.plan).toMatchObject({ mounts: [{ actions: [{ action: "create" }] }] });
      const mounted = f.path.join(f.project, ".tack/docs", "tools", "guide");
      expect(yield* fs.exists(mounted)).toBe(true);
      expect((yield* f.json("docs", "--project", "ci")).result).toMatchObject({
        resources: [{ name: "guide" }],
      });
      expect((yield* f.json("status", "--project", "ci")).result).toMatchObject({
        projects: [{ docsDestination: ".tack/docs" }],
      });
      // A setting of your own stores no attachment for a docs resource only the profile attaches.
      yield* f.json("docs", "configure", "--destination", "team-docs", "--project", "ci");
      expect(yield* f.stateBytes).toContain('"attachments": []');
      expect(
        decodeChange(
          (yield* f.json("profile", "disable", "tools:ci", "--project", "ci")).applied,
        ).members.map(({ address, outcome }) => [address.name, outcome]),
      ).toEqual([
        ["review", "removed"],
        ["guide", "removed"],
        ["run", "by-reference"],
      ]);

      const user = yield* f.json("profile", "enable", "tools:ci", "--user");
      expect(
        decodeChange(user.applied).members.map(({ address, outcome }) => [address.name, outcome]),
      ).toEqual([
        ["review", "added"],
        ["guide", "needs-project"],
        ["run", "by-reference"],
      ]);

      // A member of an extension that is off waits in the profile, and no mount is planned for it.
      yield* mutateStateFixture(f.options, ({ data: { enabledExtensions: _all, ...data } }) => ({
        format: 1,
        data,
      }));
      const off = yield* f.json("profile", "enable", "tools:ci", "--project", "ci");
      expect(
        decodeChange(off.applied).members.map(({ address, outcome }) => [address.name, outcome]),
      ).toEqual([
        ["review", "added"],
        ["guide", "extension-off"],
        ["run", "extension-off"],
      ]);
      expect((yield* f.json("sync", "--project", "ci")).plan).toMatchObject({ mounts: [] });
    }),
  );

  test.effect("says what else selects, replaces or blocks a member", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      const ops = f.path.join(f.root, "ops");
      yield* seedSource(
        ops,
        profileSourceFiles({
          "tack.yaml":
            "version: 1\nname: ops\nskills: [{path: skills}]\nprofiles: [{name: base, path: base.yaml}]\n",
          "base.yaml": "version: 1\nname: base\nmembers: [ops:skill:review]\n",
        }),
      );
      yield* registerSource(f.options, { sourcePath: ops });
      const optIn = (name: string, ...more: ReadonlyArray<string>) =>
        f.write(
          `source/skills/${name}/SKILL.md`,
          bareSkillText(name, { tack: ["activation: opt-in", ...more] }),
        );
      const needs = (name: string) => ["dependencies:", `  - tools:skill:${name}`];
      yield* optIn("base");
      yield* optIn("kit");
      yield* optIn("tool");
      yield* optIn("user", ...needs("kit"), "  - tools:skill:tool");
      yield* optIn("stuck", ...needs("notes"));
      yield* f.write(
        "source/tack.yaml",
        "version: 1\nname: tools\nskills: [{path: skills}]\ndocs: [{name: guide, path: docs}, {name: more, path: more}]\nprofiles: [{name: ci, path: ci.yaml}, {name: other, path: other.yaml}]\n",
      );
      yield* f.write("source/docs/index.md", "# Guide\n");
      yield* f.write("source/more/index.md", "# More\n");
      yield* f.write(
        "source/ci.yaml",
        "version: 1\nname: ci\nmembers: [tools:skill:review, tools:skill:base, tools:skill:kit, tools:skill:stuck, tools:docs:guide, tools:docs:more]\n",
      );
      yield* f.write(
        "source/other.yaml",
        "version: 1\nname: other\nmembers: [tools:skill:base, tools:docs:more]\n",
      );
      yield* f.tack("pick", "include", "ops:skill:review", "--project", "ci");
      yield* f.tack("pick", "include", "tools:skill:user", "--project", "ci");
      yield* f.tack("pick", "exclude", "tools:skill:notes", "--project", "ci");
      yield* f.tack("docs", "attach", "guide", "--project", "ci");
      yield* f.json("profile", "enable", "tools:other", "--project", "ci");
      const enabled = yield* f.json("profile", "enable", "tools:ci", "--project", "ci");
      expect(
        decodeChange(enabled.applied).members.map(({ address, outcome, by }) => [
          address.name,
          outcome,
          by,
        ]),
      ).toEqual([
        ["review", "superseded", undefined],
        ["base", "kept", "profile"],
        ["kit", "kept", "dependency"],
        ["stuck", "blocked", undefined],
        ["guide", "kept", "attachment"],
        ["more", "kept", "profile"],
      ]);
      // A docs resource you attach and a profile names, or two profiles name, is mounted once.
      expect((yield* f.json("docs", "--project", "ci")).result).toMatchObject({
        resources: [{ name: "guide" }, { name: "more" }],
      });
      const details = yield* f.tack("status", "--project", "ci", "--details");
      expect(details.replace(/\s+/g, " ")).toContain("user (yours)");
      expect(details.replace(/\s+/g, " ")).toContain("base (tools/ci, tools/other)");
      expect(details.replace(/\s+/g, " ")).toContain("style (default)");
      expect(details.replace(/\s+/g, " ")).toContain("tool (dependency)");
    }),
  );

  test.effect(
    "names a layer by its registration when an earlier source holds its label or its source is gone",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        const twin = f.path.join(f.root, "twin");
        const named = (name: string) =>
          `version: 1\nname: ${name}\nskills: [{path: skills}]\nprofiles: [{name: ci, path: ci.yaml}]\n`;
        yield* seedSource(twin, profileSourceFiles({ "tack.yaml": named("twin") }));
        const registered = yield* registerSource(f.options, { sourcePath: twin });
        const registration = {
          id: yield* placeSource(f.options, registered.registration.id, "last"),
        };
        yield* f.json("profile", "enable", "tools:ci", "--project", "ci");
        yield* f.json("profile", "enable", "twin:ci", "--project", "ci");
        // The twin takes the label tools, which the source before it in the state holds: it has none.
        yield* f.write("twin/tack.yaml", named("tools"));

        const unlabeled = yield* f.json("profile", "disable", "twin:ci", "--project", "ci");
        expect(unlabeled.diagnostics[0]).toMatchObject({
          code: "profile-layer-not-found",
          message: expect.stringContaining(`tools:ci, ${registration.id}:ci`),
        });
        const missing = yield* f.json("profile", "disable", "tools:gone", "--project", "ci");
        expect(missing.diagnostics[0]).toMatchObject({
          code: "profile-layer-not-found",
          message: expect.stringContaining(`Enabled here: `),
        });
        yield* f.json("profile", "disable", `${registration.id}:ci`, "--project", "ci");
        expect(yield* f.stateBytes).not.toContain(`"sourceRegistrationId": "${registration.id}"`);

        // A layer of a source the state no longer registers names neither a label nor a folder.
        yield* mutateStateFixture(f.options, (state) => ({
          ...state,
          data: {
            ...state.data,
            sources: state.data.sources.filter(({ id }) => id !== f.sourceId),
          },
        }));
        const unresolved = yield* f.json("status", "--project", "ci");
        const layer = unresolved.diagnostics.find(
          ({ code }) => code === "profile-layer-unresolved",
        );
        expect(layer?.message).toBe(
          `The profile ci cannot be read: its source is no longer registered. Turn the profile off with \`tack profile disable ${f.sourceId}:ci --project ci\`. It brings nothing meanwhile, and sync removes the links only it brought.`,
        );
        expect(layer?.message).not.toContain("tack check");
        // No folder is left to check, so status is what names the profile.
        expect((yield* f.json("docs", "--project", "ci")).result).toMatchObject({
          setup: { next: "tack status --project ci" },
        });
        const doctor = yield* f.json("doctor");
        expect(doctor.diagnostics.map(({ message }) => message).join(" ")).toContain(
          "The profile ci cannot be read",
        );
        expect(yield* f.tack("status", "--project", "ci")).toContain("(unavailable)");
        const orphan = yield* f.json("profile", "disable", "nobody:ci", "--project", "ci");
        expect(orphan.diagnostics[0]?.message).toContain(`Enabled here: ${f.sourceId}:ci`);
        const save = yield* f.json(
          "profile",
          "save",
          twin,
          "copy",
          "--input",
          "project",
          "--project",
          "ci",
        );
        expect(save.plan).toMatchObject({
          findings: expect.arrayContaining([
            expect.objectContaining({
              code: "profile-copy-input-unresolved",
              message: expect.stringContaining("enabled profile ci does not resolve"),
            }),
          ]),
        });
      }),
  );

  test.effect("saves the members and docs an enabled profile brings", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      yield* f.write(
        "source/tack.yaml",
        "version: 1\nname: tools\nskills: [{path: skills}]\ndocs: [{name: guide, path: docs}]\nprofiles: [{name: ci, path: ci.yaml}]\n",
      );
      yield* f.write("source/docs/index.md", "# Guide\n");
      yield* f.write(
        "source/ci.yaml",
        "version: 1\nname: ci\nmembers: [tools:skill:review, tools:docs:guide]\n",
      );
      yield* f.json("profile", "enable", "tools:ci", "--project", "ci");
      const save = yield* f.json(
        "profile",
        "save",
        f.source,
        "copy",
        "--input",
        "project",
        "--project",
        "ci",
      );
      expect(save.plan).toMatchObject({
        findings: [],
        members: expect.arrayContaining([
          expect.objectContaining({ address: expect.objectContaining({ name: "review" }) }),
          expect.objectContaining({ address: expect.objectContaining({ name: "guide" }) }),
        ]),
      });
      // The edited file no longer resolves whole, so the save names the profile by its reference.
      yield* f.write("source/ci.yaml", "version: 1\nname: ci\nmembers: [tools:skill:gone]\n");
      const refused = yield* f.json(
        "profile",
        "save",
        f.source,
        "copy",
        "--input",
        "project",
        "--project",
        "ci",
      );
      expect(refused.plan).toMatchObject({
        findings: [
          { message: expect.stringContaining("enabled profile tools:ci does not resolve") },
        ],
      });
    }),
  );

  test.effect.each([
    ["an unknown source", ["profile", "enable", "nowhere:ci"], "profile-source-linkage"],
    ["a reference with no profile", ["profile", "enable", "tools"], "profile-source-linkage"],
    ["an undeclared profile", ["profile", "enable", "tools:gone"], "profile-undeclared"],
    [
      "a member that does not resolve",
      ["profile", "enable", "tools:broken"],
      "profile-member-missing",
    ],
    [
      "disabling a profile nothing declares",
      ["profile", "disable", "tools:gone"],
      "profile-layer-not-found",
    ],
  ] as const)("refuses %s and writes nothing", ([, args, code]) =>
    Effect.gen(function* () {
      const f = yield* fixture;
      yield* f.write(
        "source/tack.yaml",
        "version: 1\nname: tools\nskills: [{path: skills}]\nprofiles: [{name: ci, path: ci.yaml}, {name: broken, path: broken.yaml}]\n",
      );
      yield* f.write(
        "source/broken.yaml",
        "version: 1\nname: broken\nmembers: [tools:skill:gone]\n",
      );
      const before = yield* f.stateBytes;
      const refused = yield* f.json(...args, "--project", "ci");
      expect(refused).toMatchObject({ classification: "domain", applied: null });
      expect(refused.diagnostics[0]?.code).toBe(code);
      expect(yield* f.stateBytes).toBe(before);
    }),
  );

  test.effect(
    "refuses a fixed context, and fixed apply replaces the layers it is forced over",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        const apply = [
          "profile",
          "apply",
          "tools:ci",
          "--project",
          "ci",
          "--target-root",
          f.project,
        ];
        yield* f.json("profile", "enable", "tools:ci", "--project", "ci");
        expect((yield* f.json(...apply)).plan).toMatchObject({
          refused: true,
          existing: ["enabled profile layers"],
        });
        yield* f.json(...apply, "--force", "--apply");
        expect(yield* f.stateBytes).not.toContain("profileLayers");
        for (const command of ["enable", "disable"]) {
          const refused = yield* f.json("profile", command, "tools:ci", "--project", "ci");
          expect(refused.diagnostics[0]?.code).toBe("profile-fixed-context");
        }
      }),
  );

  test.effect("keeps a docs mount its profile cannot read, and reports every sync of it", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      const declared = `version: 1\nname: tools\nskills: [{path: skills}]\ndocs: [{name: guide, path: docs}]\nprofiles: [{name: ci, path: ci.yaml}]\n`;
      const profile = "version: 1\nname: ci\nmembers: [tools:skill:review, tools:docs:guide]\n";
      yield* f.write("source/tack.yaml", declared);
      yield* f.write("source/docs/index.md", "# Guide\n");
      yield* f.write("source/ci.yaml", profile);
      yield* f.fs.makeDirectory(f.path.join(f.root, "git"));
      yield* f.json("profile", "enable", "tools:ci", "--project", "ci");
      yield* f.json("sync", "--project", "ci", "--apply");
      const docsOnly = f.json("sync", "--no-adapters", "--project", "ci");
      const refresh = f.json("project", "refresh", "--project", "ci");
      const codes = (envelope: Effect.Success<typeof docsOnly>) =>
        envelope.diagnostics.map(({ code }) => code);
      const docsText = f.tack("sync", "--no-adapters", "--project", "ci");
      const removed = (envelope: Effect.Success<typeof docsOnly>) =>
        JSON.stringify(envelope.plan).includes('"action":"remove"');

      // The source or the resource does not read: its mount waits for the repair.
      for (const broken of [
        f.write("source/tack.yaml", "version: 1\nname: [\n"),
        f.fs.rename(`${f.source}/docs`, `${f.source}/moved`),
      ]) {
        yield* broken;
        for (const command of [docsOnly, refresh]) {
          const result = yield* command;
          expect(result).toMatchObject({ classification: "partial" });
          expect(codes(result)).toContain("profile-layer-unresolved");
          expect(removed(result)).toBe(false);
        }
        yield* f.write("source/tack.yaml", declared);
      }
      yield* f.fs.rename(`${f.source}/moved`, `${f.source}/docs`);

      // The profile itself does not read, so it brings nothing, and both commands say so.
      yield* f.write("source/ci.yaml", "version: 1\nname: ci\nmembers: [\n");
      for (const command of [docsOnly, refresh]) {
        const result = yield* command;
        expect(result.classification).toBe("partial");
        expect(codes(result)).toContain("profile-layer-unresolved");
      }
      // The text says why the links go, and no docs row of it repeats as a diagnostic.
      const said = (yield* docsText).replace(/\s+/g, " ");
      expect(said).toContain("profile-layer-unresolved");
      expect(said).toContain("The profile tools:ci cannot be read:");
      expect(said).toContain("tack profile check tools:ci");
      yield* f.write("source/ci.yaml", profile);
      expect(codes(yield* docsOnly)).toEqual([]);
      expect(yield* docsText).not.toContain("Warnings");
      yield* f.json("docs", "attach", "guide", "--project", "ci");
      yield* f.fs.rename(`${f.source}/docs`, `${f.source}/moved`);
      const attached = yield* docsText;
      expect(attached.match(/docs-resource-unavailable/g)).toHaveLength(1);
      expect(attached).toContain("profile-layer-unresolved");
      yield* f.json("docs", "detach", `${f.sourceId}:guide`, "--project", "ci");
      yield* f.fs.rename(`${f.source}/moved`, `${f.source}/docs`);

      // With the docs extension off there is no docs row at all, and the reason still shows.
      yield* f.write("source/ci.yaml", "version: 1\nname: ci\nmembers: [\n");
      const listed = yield* f.json("docs", "--project", "ci");
      expect(listed.result).toMatchObject({
        setup: {
          code: "no-docs-attached",
          message: expect.stringContaining("its enabled profile tools:ci does not fully resolve"),
          next: `tack profile check tools:ci`,
        },
      });
      expect(yield* f.tack("docs", "--project", "ci")).not.toContain("docs attach");
      yield* mutateStateFixture(f.options, ({ data: { enabledExtensions: _all, ...data } }) => ({
        format: 1,
        data,
      }));
      const none = yield* docsText;
      expect(none).toContain("No docs mounts are attached.");
      expect(none).toContain("profile-layer-unresolved");
      yield* mutateStateFixture(f.options, (state) => ({
        ...state,
        data: { ...state.data, enabledExtensions: ["docs"] },
      }));
      yield* f.write("source/ci.yaml", profile);

      // A mount nobody wants is removed although its resource does not read.
      yield* f.fs.rename(`${f.source}/docs`, `${f.source}/moved`);
      yield* f.json("profile", "disable", "tools:ci", "--project", "ci");
      expect(removed(yield* docsOnly)).toBe(true);
    }),
  );

  test.effect("reads its profile beside a broken declaration, and names one it lost", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      const declare = (...profiles: ReadonlyArray<string>) =>
        f.write(
          "source/tack.yaml",
          `version: 1\nname: tools\nskills: [{path: skills}]\nprofiles: [${profiles.join(", ")}]\n`,
        );
      const ci = "{name: ci, path: ci.yaml}";
      const layer = f
        .json("status", "--project", "ci")
        .pipe(
          Effect.map(({ diagnostics }) =>
            diagnostics.find(({ code }) => code === "profile-layer-unresolved"),
          ),
        );
      yield* f.json("profile", "enable", "tools:ci", "--project", "ci");
      const twin = "{name: twin, path: twin.yaml}";
      yield* declare(ci, "{name: oops}", twin, twin);
      expect(yield* layer).toBeUndefined();
      yield* declare(twin);
      expect(yield* layer).toBeDefined();
      const doctor = yield* f.json("doctor");
      expect(JSON.stringify(doctor)).toContain(`"tack","profile","check","tools:ci"`);
    }),
  );

  test.effect.each([
    [
      "is gone",
      (f: LayerFixture) => f.fs.remove(`${f.source}/ci.yaml`),
      (source: string) => `is missing from ${source}/ci.yaml. Restore the file.`,
    ],
    [
      "cannot be opened",
      (f: LayerFixture) => f.fs.chmod(`${f.source}/ci.yaml`, 0o000),
      (source: string) =>
        `cannot be read: ${source}/ci.yaml is not readable. Make the file readable.`,
    ],
    [
      "is not YAML",
      (f: LayerFixture) => f.write("source/ci.yaml", "{{"),
      (source: string) =>
        `cannot be read: ${source}/ci.yaml is not a valid profile file. Repair the file.`,
    ],
    [
      "has an unknown field",
      (f: LayerFixture) =>
        f.write("source/ci.yaml", "version: 1\nname: ci\nmembers: []\nother: 1\n"),
      (source: string) =>
        `cannot be read: ${source}/ci.yaml is not a valid profile file. Repair the file.`,
    ],
    [
      "has a newer version",
      (f: LayerFixture) => f.write("source/ci.yaml", "version: 2\nname: ci\nmembers: []\n"),
      (source: string) =>
        `cannot be read: ${source}/ci.yaml has a version this release does not support. Use profile version 1.`,
    ],
    [
      "has another name",
      (f: LayerFixture) => f.write("source/ci.yaml", "version: 1\nname: dev\nmembers: []\n"),
      (source: string) =>
        `cannot be read: ${source}/ci.yaml names another profile. Make the name field of the file and its declared name agree.`,
    ],
    [
      "is a folder",
      (f: LayerFixture) =>
        Effect.andThen(
          f.fs.remove(`${f.source}/ci.yaml`),
          f.fs.makeDirectory(`${f.source}/ci.yaml`),
        ),
      (source: string) =>
        `cannot be read: ${source}/ci.yaml is not a regular file. Declare a YAML file.`,
    ],
    [
      "links outside its source",
      (f: LayerFixture) =>
        Effect.andThen(
          f.fs.rename(`${f.source}/ci.yaml`, `${f.root}/ci.yaml`),
          f.fs.symlink(`${f.root}/ci.yaml`, `${f.source}/ci.yaml`),
        ),
      (source: string) =>
        `cannot be read: ${source}/ci.yaml is outside its source. Move the file into the source.`,
    ],
    [
      "lies in another source",
      (f: LayerFixture) =>
        Effect.andThen(
          f.write("source/nested/tack.yaml", "version: 1\nname: nested\n"),
          Effect.andThen(
            f.write("source/nested/ci.yaml", "version: 1\nname: ci\nmembers: []\n"),
            declareProfiles(f, "{name: ci, path: nested/ci.yaml}"),
          ),
        ),
      (source: string) =>
        `cannot be read: ${source}/nested/ci.yaml belongs to another source. Move the file out of that source.`,
    ],
    [
      "belongs to another entry too",
      (f: LayerFixture) =>
        Effect.andThen(
          f.write("source/guide/ci.yaml", "version: 1\nname: ci\nmembers: []\n"),
          f.write(
            "source/tack.yaml",
            "version: 1\nname: tools\nagents: [{path: guide}]\nprofiles: [{name: ci, path: guide/ci.yaml}]\n",
          ),
        ),
      (source: string) =>
        `cannot be read: ${source}/guide/ci.yaml also belongs to another entry of tack.yaml. Exclude the file from that entry, or move it out.`,
    ],
    [
      "has a path its source cannot declare",
      (f: LayerFixture) => declareProfiles(f, "{name: ci, path: tack.yaml}"),
      (source: string) =>
        `cannot be read: ${source}/tack.yaml is not a path its source can declare. Declare a source-relative path to a profile file.`,
    ],
    [
      "is not declared",
      (f: LayerFixture) => declareProfiles(f),
      (source: string) =>
        `is missing from the profiles list of ${source}/tack.yaml. Declare it again.`,
    ],
    [
      "is declared twice",
      (f: LayerFixture) =>
        declareProfiles(f, "{name: ci, path: ci.yaml}", "{name: ci, path: other.yaml}"),
      (source: string) =>
        `cannot be read: ${source}/tack.yaml declares its name or its file more than once. Keep one declaration.`,
    ],
  ] as const)("says why a profile that %s brings nothing, and what to do", ([, broken, cause]) =>
    Effect.gen(function* () {
      const f = yield* fixture;
      yield* f.json("profile", "enable", "tools:ci", "--project", "ci");
      yield* broken(f);
      const said = `The profile tools:ci ${cause(f.source)}`;
      const sync = yield* f.json("sync", "--project", "ci");
      expect(sync.classification).toBe("partial");
      expect(
        sync.diagnostics.find(({ code }) => code === "profile-layer-unresolved")?.message,
      ).toBe(
        `${said} Check it with \`tack profile check tools:ci\`, or turn the profile off with \`tack profile disable tools:ci --project ci\`. It brings nothing meanwhile, and sync removes the links only it brought.`,
      );
      const text = (yield* f.tack("sync", "--project", "ci")).replace(/\s+/g, " ");
      expect(text).toContain("turn the profile off with");
      const doctor = yield* f.json("doctor");
      expect(doctor.result).toMatchObject({
        checks: expect.arrayContaining([
          expect.objectContaining({ id: "profiles", outcome: "failed", message: said }),
        ]),
      });
      yield* f.fs.chmod(`${f.source}/ci.yaml`, 0o755).pipe(Effect.ignore);
    }),
  );

  test.effect("says that the source of an enabled profile does not read", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      yield* f.json("profile", "enable", "tools:ci", "--user");
      yield* f.write("source/tack.yaml", "version: 1\nname: [\n");
      const status = yield* f.json("status", "--user");
      expect(
        status.diagnostics.find(({ code }) => code === "profile-layer-unresolved")?.message,
      ).toBe(
        `The profile ci cannot be read: its source at ${f.source} is not healthy. Restore or repair the source. Check it with \`tack source check ${f.source}\`, or turn the profile off with \`tack profile disable ${f.sourceId}:ci --user\`. It brings nothing meanwhile, and sync removes the links only it brought, except docs mounts of that source.`,
      );
    }),
  );

  test.effect("names the check of the source when a profile does not fully resolve", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      yield* f.write("source/ci.yaml", "version: 1\nname: ci\nmembers: [tools:skill:gone]\n");
      const refused = yield* f.json("profile", "enable", "tools:ci", "--project", "ci");
      expect(refused.diagnostics[0]).toMatchObject({
        code: "profile-member-missing",
        message: expect.stringContaining("Repair gone in its owning source"),
      });
      expect(refused.next).toEqual([`tack profile check tools:ci`]);
    }),
  );

  test.effect("points docs commands at what they can change when a profile attaches docs", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      yield* f.write(
        "source/tack.yaml",
        "version: 1\nname: tools\nskills: [{path: skills}]\ndocs: [{name: guide, path: docs}, {name: more, path: more}]\nprofiles: [{name: ci, path: ci.yaml}]\n",
      );
      yield* f.write("source/docs/index.md", "# Guide\n");
      yield* f.write("source/more/index.md", "# More\n");
      yield* f.write(
        "source/ci.yaml",
        "version: 1\nname: ci\nmembers: [tools:docs:guide, tools:docs:more]\n",
      );
      yield* f.json("profile", "enable", "tools:ci", "--project", "ci");
      yield* f.json("sync", "--project", "ci", "--apply");

      expect((yield* f.json("docs", "--project", "ci")).result).toMatchObject({
        fromProfiles: [{ name: "guide" }, { name: "more" }],
      });
      const list = yield* f.tack("docs", "--project", "ci");
      expect(list).toContain("an enabled profile");
      expect(list).toContain("tack docs attach guide --project ci");
      const target = yield* f.json("docs", "target", "--project", "ci");
      expect(target.diagnostics[0]?.code).toBe("docs-default-unset");
      const attach = "tack docs attach guide --project ci";
      expect(target.next[0]).toEqual(attach);
      const refused = yield* f.json("docs", "configure", "--default", "guide", "--project", "ci");
      expect(refused.diagnostics[0]?.code).toBe("docs-default-not-attached");
      expect(refused.next).toEqual([attach]);
      const before = yield* f.stateBytes;
      const detach = yield* f.json("docs", "detach", "guide", "--project", "ci");
      expect(detach.diagnostics[0]?.code).toBe("docs-attached-by-profile");
      expect(yield* f.stateBytes).toBe(before);

      // The command they name works, and the writing default can then be set.
      yield* f.json("docs", "attach", "tools:guide", "--project", "ci");
      const next = yield* f.json("docs", "target", "--project", "ci");
      expect(next.next).toEqual(["tack docs configure --project ci --default guide"]);
      const configured = yield* f.json(
        "docs",
        "configure",
        "--project",
        "ci",
        "--default",
        "tools:guide",
      );
      expect(configured.classification).toBe("success");
      // An attachment of your own stays when the profile that also names it is turned off.
      const disabled = yield* f.json("profile", "disable", "tools:ci", "--project", "ci");
      expect(
        decodeChange(disabled.applied).members.map(({ address, outcome }) => [
          address.name,
          outcome,
        ]),
      ).toEqual([
        ["guide", "kept"],
        ["more", "removed"],
      ]);
      expect((yield* f.json("docs", "--project", "ci")).result).toMatchObject({
        resources: [{ name: "guide" }],
      });
    }),
  );

  test.effect("offers an include only when profiles bring every candidate of a collision", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      const ops = f.path.join(f.root, "ops");
      yield* seedSource(
        ops,
        profileSourceFiles({
          "tack.yaml": "version: 1\nname: ops\nskills: [{path: skills}]\n",
          "skills/deploy/SKILL.md": bareSkillText("deploy", {
            tack: ["dependencies:", "  - ops:skill:review"],
          }),
          "skills/review/SKILL.md": bareSkillText("review", { tack: ["activation: opt-in"] }),
        }),
      );
      const { registration } = yield* registerSource(f.options, { sourcePath: ops });
      yield* f.json("profile", "enable", "tools:ci", "--project", "ci");
      const message = (yield* f.json("sync", "--project", "ci")).diagnostics.find(
        ({ code }) => code === "selection-collision",
      )?.message;
      expect(message).toContain("Enabled profiles bring 1 of them");
      expect(message).not.toContain("An include of the one you want");

      // A sync of another source reports neither its profiles nor the members you keep out.
      yield* f.tack("pick", "exclude", "tools:skill:review", "--project", "ci");
      yield* f.write(
        "source/ci.yaml",
        "version: 1\nname: ci\nmembers: [tools:skill:review, tools:skill:gone]\n",
      );
      const codes = (source: string) =>
        f
          .json("sync", "--project", "ci", "--source", source)
          .pipe(Effect.map(({ diagnostics }) => diagnostics.map(({ code }) => code)));
      expect(yield* codes("ops")).toEqual([]);
      expect(yield* codes("tools")).toEqual(
        expect.arrayContaining(["profile-layer-unresolved", "profile-layer-overridden"]),
      );

      // Removing a source lists the profiles of others it leaves incomplete, and its own by label.
      yield* f.write("source/ci.yaml", "version: 1\nname: ci\nmembers: [ops:skill:deploy]\n");
      const lost = yield* f.json("source", "remove", "ops");
      expect(lost.plan).toMatchObject({
        profileLayers: [],
        incompleteLayers: [{ profileName: "ci", members: [{ name: "deploy" }] }],
      });
      expect(yield* f.tack("source", "remove", "ops")).toContain(
        "members that no longer resolve: deploy",
      );
      const gone = yield* f.tack("source", "remove", "tools", "--apply");
      expect(gone).toContain("tools/ci");
      expect(gone).toContain("tack sync --project ci");
      expect(registration.id).not.toBe(f.sourceId);
    }),
  );

  test.effect("says which members the next sync links, and which collide", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      const ops = f.path.join(f.root, "ops");
      yield* seedSource(
        ops,
        profileSourceFiles({
          "tack.yaml":
            "version: 1\nname: ops\nskills: [{path: skills}]\nprofiles: [{name: base, path: base.yaml}]\n",
          "base.yaml": "version: 1\nname: base\nmembers: [ops:skill:notes]\n",
          "skills/notes/SKILL.md": bareSkillText("notes"),
          "skills/style/SKILL.md": bareSkillText("style", { tack: ["activation: opt-in"] }),
        }),
      );
      yield* registerSource(f.options, { sourcePath: ops });
      yield* f.write("source/ci.yaml", "version: 1\nname: ci\nmembers: [tools:skill:notes]\n");
      const change = (command: string, profile: string) =>
        f
          .json("profile", command, profile, "--project", "ci")
          .pipe(Effect.map(({ applied }) => decodeChange(applied)));

      // Both notes are defaults and collide, so enabling one profile is what links its member.
      yield* f.json("sync", "--project", "ci", "--apply");
      const enabled = yield* change("enable", "tools:ci");
      expect(enabled.members).toMatchObject([{ outcome: "added" }]);
      expect(enabled.collisions).toBeUndefined();
      expect(plannedLinks((yield* f.json("sync", "--project", "ci")).plan)).toContain(
        "link-create notes",
      );
      yield* f.json("sync", "--project", "ci", "--apply");
      // A second profile with the same name collides with the first.
      const second = yield* change("enable", "ops:base");
      expect(second.members).toMatchObject([{ outcome: "collides" }]);
      expect(second.collisions).toMatchObject([[{ name: "notes" }, { name: "notes" }]]);
      yield* change("disable", "ops:base");
      // Disabling returns to the collision of the defaults.
      const disabled = yield* change("disable", "tools:ci");
      expect(disabled.members).toMatchObject([{ outcome: "collides" }]);
      expect(disabled.collisions).toHaveLength(1);
      expect(plannedLinks((yield* f.json("sync", "--project", "ci")).plan)).toContain(
        "link-remove notes",
      );
      yield* f.tack("profile", "enable", "tools:ci", "--project", "ci");
      const text = yield* f.tack("profile", "disable", "tools:ci", "--project", "ci");
      expect(text).toContain("collides with another resource of its name");
      expect(text.replace(/\s+/g, " ")).toMatch(
        /skill notes is needed by (ops, tools|tools, ops): sync links none of them/,
      );
    }),
  );

  test.effect("says that a dependency of a member collides, which no member row shows", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      const ops = f.path.join(f.root, "ops");
      yield* seedSource(
        ops,
        profileSourceFiles({
          "tack.yaml": "version: 1\nname: ops\nskills: [{path: skills}]\n",
          "skills/style/SKILL.md": bareSkillText("style"),
        }),
      );
      yield* registerSource(f.options, { sourcePath: ops });
      yield* f.write(
        "source/skills/style/SKILL.md",
        bareSkillText("style", { tack: ["activation: opt-in"] }),
      );
      // The check sees the default twin of the required dependency before any sync.
      expect((yield* f.json("profile", "check", "tools:ci")).result).toMatchObject({
        findings: [
          {
            code: "profile-dependency-twin",
            severity: "warning",
            message: expect.stringContaining(
              "Required tools:skill:style shares its name with ops:skill:style",
            ),
          },
        ],
      });
      const enabled = yield* f.json("profile", "enable", "tools:ci", "--project", "ci");
      expect(decodeChange(enabled.applied)).toMatchObject({
        members: [{ address: { name: "review" }, outcome: "added" }],
        collisions: [[{ name: "style" }, { name: "style" }]],
      });
      // Excluding the dependency would block review, so the fix names an include of it instead.
      for (const command of ["sync", "status"]) {
        const text = yield* f.tack(command, "--project", "ci");
        expect(text).toContain("tack pick exclude ops:skill:style --project ci");
        expect(text).toContain("tack pick include tools:skill:style --project ci");
        expect(text).not.toContain("tack pick exclude tools:skill:style");
      }
      // Listing the dependency as a member settles it, as the check advises.
      yield* f.write(
        "source/ci.yaml",
        "version: 1\nname: ci\nmembers: [tools:skill:review, tools:skill:style]\n",
      );
      expect((yield* f.json("profile", "check", "tools:ci")).result).toMatchObject({
        findings: [],
      });
      // A member of another source with the dependency's name can never be delivered with it.
      yield* f.write(
        "source/ci.yaml",
        "version: 1\nname: ci\nmembers: [tools:skill:review, ops:skill:style]\n",
      );
      expect((yield* f.json("profile", "check", "tools:ci")).result).toMatchObject({
        findings: [
          {
            code: "profile-inventory-collision",
            severity: "error",
            line: 3,
            message: expect.stringContaining(
              "ops:skill:style and tools:skill:style share the name",
            ),
          },
        ],
      });
    }),
  );

  test.effect("takes the name that views give a source that does not read", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      yield* f.json("profile", "enable", "tools:ci", "--project", "ci");
      yield* f.write("source/tack.yaml", "version: 1\nname: [\n");
      expect(yield* f.tack("status", "--project", "ci")).toContain("source/ci on");
      const refused = yield* f.json("profile", "disable", "tools:ci", "--project", "ci");
      expect(refused.diagnostics[0]?.code).toBe("profile-layer-not-found");
      expect(refused.next).toEqual([`tack profile disable ${f.sourceId}:ci --project ci`]);
      const disabled = yield* f.json("profile", "disable", "source:ci", "--project", "ci");
      expect(decodeChange(disabled.applied)).toMatchObject({ changed: true });
      expect(yield* f.stateBytes).not.toContain("profileLayers");
    }),
  );

  test.effect("syncs a user profile, whose links a project exclude cannot hide", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      const planned = (yield* f.json("sync", "--user")).plan;
      const before = yield* f.stateBytes;
      yield* f.json("profile", "enable", "tools:ci", "--user");
      expect(plannedLinks((yield* f.json("sync", "--user")).plan)).toContain("link-create review");
      yield* f.json("sync", "--user", "--apply");
      const refused = yield* f.json("pick", "exclude", "tools:skill:review", "--project", "ci");
      expect(refused.diagnostics[0]?.code).toBe("project-exclude-refused");
      yield* f.json("profile", "disable", "tools:ci", "--user");
      expect(plannedLinks((yield* f.json("sync", "--user")).plan)).toContain("link-remove review");
      yield* f.json("sync", "--user", "--apply");
      expect((yield* f.json("sync", "--user")).plan).toEqual(planned);
      expect(yield* f.stateBytes).toBe(before);
    }),
  );

  test.effect("disabling a reference with a part too many disables nothing", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      yield* f.json("profile", "enable", "tools:ci", "--project", "ci");
      const before = yield* f.stateBytes;
      const refused = yield* f.json("profile", "disable", "tools:ci:more", "--project", "ci");
      expect(refused.diagnostics[0]?.code).toBe("profile-layer-not-found");
      expect(yield* f.stateBytes).toBe(before);
    }),
  );

  test.effect("disabling a declared profile that is not enabled changes nothing", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      const before = yield* f.stateBytes;
      const disabled = yield* f.json("profile", "disable", "tools:ci", "--user");
      expect(decodeChange(disabled.applied)).toMatchObject({ changed: false, enabled: false });
      expect(yield* f.stateBytes).toBe(before);
      expect(yield* f.tack("profile", "disable", "tools:ci", "--user")).toContain(
        "is not enabled for the user namespace; nothing changed.",
      );
    }),
  );

  test.effect(
    "lists where a profile is enabled, and removal previews name the layers that go",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        yield* mutateStateFixture(f.options, (state) => ({
          ...state,
          data: {
            ...state.data,
            projects: [
              ...state.data.projects,
              { name: "plain", gitCommonDirectory: f.path.join(f.root, "plain"), roots: [f.home] },
            ],
          },
        }));
        yield* f.json("profile", "enable", "tools:ci", "--project", "ci");
        yield* f.json("profile", "enable", "tools:ci", "--user");
        const both = [{ _tag: "user" }, { _tag: "project", projectName: "ci" }];
        expect((yield* f.json("profile")).result).toMatchObject({
          profiles: [{ reference: "tools:ci", enabledFor: both }],
        });
        expect(yield* f.tack("profile")).toContain("enabled for user, ci");
        expect((yield* f.json("pick")).result).toMatchObject({
          choices: [],
          profileLayers: both.map((namespace) => ({ namespace, profileName: "ci" })),
        });
        expect(yield* f.tack("pick", "--project", "ci")).toContain("tools/ci");
        expect((yield* f.json("project", "remove", "ci")).plan).toMatchObject({
          profileLayers: [{ namespace: both[1], profileName: "ci" }],
        });
        expect(yield* f.tack("source", "remove", "tools")).toContain("2 profile layers to delete");
        yield* f.json("source", "remove", "tools", "--apply");
        expect(yield* f.stateBytes).not.toMatch(/profileLayers|userProfileLayers/i);
      }),
  );
});
