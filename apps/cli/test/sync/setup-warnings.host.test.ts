import { expect, it } from "@effect/vitest";
import { Effect, Path } from "effect";
import { expectPartial, expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { declare, seedSource, skillText } from "#test/support/source-tree.ts";
import {
  addShadowingSources,
  hostTack,
  registerClashingSource,
  withTackWorld,
} from "#test/support/tack-world.ts";

const setupCodes = new Set(["resource-shadowed", "projects-unmatched"]);

it.layer(LiveTestLayer)("the setup warnings of a sync", (syncIt) => {
  syncIt.effect(
    "names each user and project resource of one name, by each harness's rule, and still succeeds",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          yield* addShadowingSources(fixture);
          const envelope = expectSuccess(
            yield* hostTack(fixture, ["sync", "--project", "workspace"]),
          );
          const warnings = envelope.diagnostics.filter(({ code }) => setupCodes.has(code));
          expect(warnings).toEqual([
            expect.objectContaining({
              code: "projects-unmatched",
              severity: "warning",
              details: expect.objectContaining({
                next: ["tack", "project", "add", "acme", "--repository-cwd", "PATH"],
              }),
            }),
            expect.objectContaining({
              code: "resource-shadowed",
              details: expect.objectContaining({
                next: ["tack", "pick", "exclude", "team:agent:reviewer", "--project", "workspace"],
                subject: expect.objectContaining({
                  rules: [{ adapter: "claude", rule: "project" }],
                }),
              }),
            }),
            expect.objectContaining({
              code: "resource-shadowed",
              message: expect.stringContaining(
                "claude uses the user's, codex lists both, and which one cursor uses is not documented",
              ),
              details: expect.objectContaining({
                next: ["tack", "pick", "exclude", "team:skill:review", "--project", "workspace"],
                subject: expect.objectContaining({
                  rules: [
                    { adapter: "claude", rule: "user" },
                    { adapter: "codex", rule: "both" },
                    { adapter: "cursor", rule: "not-documented" },
                  ],
                }),
              }),
            }),
          ]);

          // A sync of one source reports only the warnings about its own resources.
          const shadowsOf = (source: string) =>
            hostTack(fixture, ["sync", "--project", "workspace", "--source", source]).pipe(
              Effect.map(
                (run) =>
                  expectSuccess(run).diagnostics.filter(({ code }) => code === "resource-shadowed")
                    .length,
              ),
            );
          expect(yield* shadowsOf("ada")).toBe(2);
          expect(yield* shadowsOf("source")).toBe(0);

          // The command each warning names settles it.
          expectSuccess(
            yield* hostTack(fixture, [
              "pick",
              "exclude",
              "team:skill:review",
              "--project",
              "workspace",
            ]),
          );
          const after = expectSuccess(yield* hostTack(fixture, ["sync", "--project", "workspace"]));
          expect(
            after.diagnostics
              .filter(({ code }) => code === "resource-shadowed")
              .map(({ message }) => message.startsWith("Two different agents")),
          ).toEqual([true]);
        }),
      ),
  );

  syncIt.effect(
    "reports no shadow for a user resource that collides with another, and none for a user-only sync",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          yield* addShadowingSources(fixture);
          // bob's review collides with ada's for the user, so the user's folder holds neither.
          const bob = yield* seedSource(path.join(path.dirname(fixture.sourceDirectory), "bob"), {
            "tack.yaml": declare("bob", "skills: [{path: skills}]"),
            "skills/review/SKILL.md": skillText("review", {
              tack: ["activation: opt-in", "user-activation: default"],
            }),
          });
          yield* registerClashingSource(fixture, bob);
          expect(
            expectPartial(yield* hostTack(fixture, ["sync", "--user", "--apply"])).diagnostics,
          ).toContainEqual(expect.objectContaining({ code: "selection-collision" }));
          const project = expectSuccess(
            yield* hostTack(fixture, ["sync", "--project", "workspace"]),
          );
          expect(
            project.diagnostics
              .filter(({ code }) => code === "resource-shadowed")
              .map(({ message }) => message.split(":")[0]),
          ).toEqual(["Two different agents named reviewer reach the folders of claude"]);

          // A sync of the user alone has no project to report a project's names against.
          const user = expectPartial(yield* hostTack(fixture, ["sync", "--user"]));
          expect(user.diagnostics.filter(({ code }) => setupCodes.has(code))).toEqual([]);
        }),
      ),
  );

  syncIt.effect("reports no shadow for a project resource that collides with another", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        yield* addShadowingSources(fixture);
        // carol's review is on by default too, so the project selects two and links neither.
        const carol = yield* seedSource(path.join(path.dirname(fixture.sourceDirectory), "carol"), {
          "tack.yaml": declare("carol", "skills: [{path: skills}]"),
          "skills/review/SKILL.md": skillText("review"),
        });
        yield* registerClashingSource(fixture, carol);
        const project = expectPartial(yield* hostTack(fixture, ["sync", "--project", "workspace"]));
        expect(
          project.diagnostics
            .filter(({ code }) => code === "resource-shadowed")
            .map(({ message }) => message.split(":")[0]),
        ).toEqual(["Two different agents named reviewer reach the folders of claude"]);
      }),
    ),
  );

  syncIt.effect("warns nothing when no two resources share a name and every project matches", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "claude", "--apply"]));
        const envelope = expectSuccess(
          yield* hostTack(fixture, ["sync", "--project", "workspace"]),
        );
        expect(envelope.diagnostics.filter(({ severity }) => severity === "warning")).toEqual([]);
      }),
    ),
  );
});
