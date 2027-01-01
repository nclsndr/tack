import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { harnessLink, type LinkRecord } from "../../src/domain/links/link-record-schema.ts";
import { mountLink } from "../../src/domain/links/mount-schema.ts";
import { runProfileApply } from "../../src/features/profiles/profile-apply.ts";
import { readState } from "../../src/services/state-store.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { profileFixture } from "#test/support/profile-fixture.ts";
import { declare, seedSource } from "#test/support/source-tree.ts";
import { mutateStateFixture } from "#test/support/state-fixture.ts";
import { flat, hostTack, humanTack, withTackWorld } from "#test/support/tack-world.ts";

it.layer(LiveTestLayer)("profile target guards", (test) => {
  test.effect("saved user picks need --force before a user profile replaces them", () =>
    Effect.gen(function* () {
      const { options, request, run, home, sourceId } = yield* profileFixture;
      yield* mutateStateFixture(options, (state) => ({
        ...state,
        data: {
          ...state.data,
          userChoices: [
            {
              address: { kind: "skill", name: "notes", sourceRegistrationId: sourceId },
              decision: "include",
            },
          ],
        },
      }));
      const user = {
        ...request,
        namespace: { _tag: "user" } as const,
        targetRoots: [],
        targetHome: home,
        apply: false,
      };
      const unforced = yield* run(runProfileApply(options, user));
      expect(unforced.plan.findings).toContainEqual(
        expect.objectContaining({
          code: "profile-existing-selection",
          message: expect.stringContaining("saved picks or exclusions"),
        }),
      );
      const forced = yield* run(runProfileApply(options, { ...user, force: true }));
      expect(forced.plan.findings.map((finding) => finding.code)).not.toContain(
        "profile-existing-selection",
      );
    }),
  );

  test.effect("counts a mount and an owed removal, and not a link the computed defaults made", () =>
    Effect.gen(function* () {
      const { options, request, run, project, source, sourceId } = yield* profileFixture;
      const link = harnessLink({
        adapter: "codex",
        address: { kind: "skill", name: "notes", sourceRegistrationId: sourceId },
        sourceDirectoryPath: `${source}/skills/notes`,
        sourceRegistrationId: sourceId,
        target: { _tag: "project-root", projectName: "ci", canonicalPath: project },
      });
      const mount = mountLink({
        destinationPath: `${project}/.tack/docs/${sourceId}/guide`,
        projectName: "ci",
        resource: { kind: "docs", name: "guide", sourceRegistrationId: sourceId },
        root: project,
        sourceDirectoryPath: `${source}/docs`,
      });
      const existing = (links: ReadonlyArray<LinkRecord>) =>
        mutateStateFixture(options, (state) => ({ ...state, data: { ...state.data, links } })).pipe(
          Effect.andThen(run(runProfileApply(options, { ...request, apply: false }))),
          Effect.map(({ plan }) => plan.existing),
        );
      expect(yield* existing([link])).toEqual([]);
      const owned = ["owned delivery or pending removal records"];
      expect(yield* existing([{ ...link, removal: { cause: "project-removal" } }])).toEqual(owned);
      expect(yield* existing([mount])).toEqual(owned);
    }),
  );

  test.effect("a prepared recovery of another context refuses a profile here", () =>
    Effect.gen(function* () {
      const { options, request, run, home, project, source, sourceId } = yield* profileFixture;
      yield* mutateStateFixture(options, (state) => ({
        ...state,
        data: {
          ...state.data,
          journal: [
            {
              _tag: "create",
              link: harnessLink({
                adapter: "codex",
                address: { kind: "skill", name: "notes", sourceRegistrationId: sourceId },
                sourceDirectoryPath: `${source}/skills/notes`,
                sourceRegistrationId: sourceId,
                target: { _tag: "project-root", canonicalPath: project, projectName: "ci" },
              }),
            },
          ],
        },
      }));
      const before = yield* readState(options);
      const refused = yield* run(
        runProfileApply(options, {
          ...request,
          namespace: { _tag: "user" },
          targetRoots: [],
          targetHome: home,
          force: true,
        }),
      );
      expect(refused.plan.refused).toBe(true);
      expect(refused.plan.findings).toContainEqual(
        expect.objectContaining({ code: "profile-target-recovery" }),
      );
      expect(yield* readState(options)).toEqual(before);
    }),
  );

  test.effect("refuses an agents folder that resolves outside the project, even with force", () =>
    Effect.gen(function* () {
      const { fs, path, root, project, options, request, run } = yield* profileFixture;
      yield* mutateStateFixture(options, (state) => ({
        ...state,
        data: { ...state.data, enabledAdapters: ["claude"] },
      }));
      const outside = path.join(root, "outside-agents");
      yield* fs.makeDirectory(outside);
      yield* fs.makeDirectory(path.join(project, ".claude"));
      yield* fs.symlink(outside, path.join(project, ".claude/agents"));
      const before = yield* readState(options);
      const refused = yield* run(runProfileApply(options, { ...request, force: true }));
      expect(refused.plan.refused).toBe(true);
      expect(refused.plan.findings).toContainEqual(
        expect.objectContaining({
          code: "profile-target-boundary",
          message: expect.stringContaining(path.join(project, ".claude/agents")),
        }),
      );
      expect(yield* readState(options)).toEqual(before);
    }),
  );

  test.effect("shows a refusal of a repeated --target-root in the text view, as any other", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        yield* seedSource(fixture.sourceDirectory, {
          "tack.yaml": declare(
            "source",
            "skills: [{path: skills}]",
            "profiles: [{name: ci, path: ci.yaml}]",
          ),
          "ci.yaml": "version: 1\nname: ci\nmembers: [source:skill:valid]\n",
        });
        const root = fixture.primaryRoot;
        const apply = ["profile", "apply", "source:ci", "--project", "workspace"];
        const repeated = [...apply, "--target-root", root, "--target-root", root];
        const text = yield* humanTack(fixture, repeated);
        expect(text).toContain("Fixed profile source:ci · refused before mutation\n");
        expect(flat(text)).toContain(
          "List every root of the named active project exactly once with --target-root.",
        );
        expect(text).not.toContain('"kind"');
        // The payload keeps the roots as they were asked.
        expect(decodeEnvelope((yield* hostTack(fixture, repeated)).stdout)).toMatchObject({
          classification: "domain",
          plan: { refused: true, application: { targets: [root, root] } },
        });
      }),
    ),
  );

  test.effect("a user profile without --target-home is refused at the boundary", () =>
    Effect.gen(function* () {
      const { options, request, run } = yield* profileFixture;
      const before = yield* readState(options);
      const refused = yield* run(
        runProfileApply(options, {
          ...request,
          namespace: { _tag: "user" },
          targetRoots: [],
          force: true,
        }),
      );
      expect(refused.plan.refused).toBe(true);
      expect(refused.plan.findings).toContainEqual(
        expect.objectContaining({
          code: "profile-target-boundary",
          message: expect.stringContaining("Use --target-home"),
        }),
      );
      expect(yield* readState(options)).toEqual(before);
    }),
  );
});
