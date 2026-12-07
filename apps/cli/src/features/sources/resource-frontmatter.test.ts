import { skillText } from "#test/support/source-tree.ts";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import {
  parseAgentDocument,
  parseCommandDocument,
  parseSkillDocument,
} from "./resource-frontmatter.ts";

it.effect("reads optional command frontmatter and the shared Tack metadata contract", () =>
  Effect.gen(function* () {
    expect(yield* parseCommandDocument("Plain markdown")).toEqual({
      activation: "default",
      dependencies: [],
      projects: [],
      frontmatter: {},
    });
    const command = yield* parseCommandDocument(
      "---\nname: cannot-rename\nmetadata:\n  tack: |\n    version: 1\n    activation: opt-in\n    projects: [workspace]\n    dependencies:\n      - kind: command\n        name: review\n---\n",
    );
    expect(command).toMatchObject({
      activation: "opt-in",
      projects: ["workspace"],
      dependencies: [{ kind: "command", name: "review" }],
    });
  }),
);

it.effect.each([
  ["---\nmissing closing fence", "command-frontmatter-invalid"],
  ["---\n[broken\n---", "command-frontmatter-invalid"],
  ["---\n- scalar\n---", "command-frontmatter-invalid"],
  ["---\nmetadata: invalid\n---", "command-metadata-invalid"],
  ["---\nmetadata:\n  tack: 2\n---", "command-metadata-invalid"],
  ["---\nmetadata:\n  tack: |\n    version: 99\n---", "command-metadata-invalid"],
] as const)("quarantines invalid supplied command metadata %s", ([encoded, code]) =>
  Effect.gen(function* () {
    expect(yield* Effect.flip(parseCommandDocument(encoded))).toMatchObject({ code });
  }),
);

it.effect("reads an agent's name, description, other keys and Tack metadata", () =>
  Effect.gen(function* () {
    const agent = yield* parseAgentDocument({
      fileStem: "reviewer",
      encoded:
        "---\nname: reviewer\ndescription: Reviews a diff\ntools: Read, Grep\nmodel: inherit\nmetadata:\n  tack: |\n    version: 1\n    activation: opt-in\n    dependencies:\n      - kind: skill\n        name: review\n---\nYou review diffs.\n",
    });
    expect(agent).toEqual({
      activation: "opt-in",
      dependencies: [{ kind: "skill", name: "review" }],
      projects: [],
      description: "Reviews a diff",
      name: "reviewer",
      frontmatter: {
        name: "reviewer",
        description: "Reviews a diff",
        tools: "Read, Grep",
        model: "inherit",
        metadata: {
          tack: "version: 1\nactivation: opt-in\ndependencies:\n  - kind: skill\n    name: review\n",
        },
      },
    });
  }),
);

it.effect.each([
  ["Plain markdown", "agent-frontmatter-missing"],
  ["---\nname: reviewer\ndescription: Reviews", "agent-frontmatter-missing"],
  ["---\n[broken\n---", "agent-frontmatter-invalid"],
  ["---\nname: reviewer\nname: critic\ndescription: Reviews\n---", "agent-frontmatter-invalid"],
  ["---\n- scalar\n---", "agent-frontmatter-invalid"],
  ["---\ndescription: Reviews\n---", "agent-frontmatter-invalid"],
  ["---\nname: reviewer\n---", "agent-frontmatter-invalid"],
  ["---\nname: reviewer\ndescription: ''\n---", "agent-frontmatter-invalid"],
  ["---\nname: [reviewer]\ndescription: Reviews\n---", "agent-frontmatter-invalid"],
  ["---\nname: critic\ndescription: Reviews\n---", "agent-name-mismatch"],
  ["---\nname: reviewer\ndescription: Reviews\nmetadata: invalid\n---", "agent-metadata-invalid"],
  [
    "---\nname: reviewer\ndescription: Reviews\nmetadata:\n  tack: |\n    version: 99\n---",
    "agent-metadata-invalid",
  ],
] as const)("quarantines the agent %j", ([encoded, code]) =>
  Effect.gen(function* () {
    expect(yield* Effect.flip(parseAgentDocument({ fileStem: "reviewer", encoded }))).toMatchObject(
      { code },
    );
  }),
);

it.effect.each([
  ["metadata: invalid", "The frontmatter's `metadata` must be a mapping."],
  ["metadata:\n  tack: 3", "The frontmatter's `metadata.tack` must be a string."],
] as const)(
  "names the frontmatter, not SKILL.md, when an agent's %j is wrong",
  ([lines, message]) =>
    Effect.gen(function* () {
      const encoded = `---\nname: reviewer\ndescription: Reviews\n${lines}\n---`;
      expect(
        yield* Effect.flip(parseAgentDocument({ fileStem: "reviewer", encoded })),
      ).toMatchObject({
        code: "agent-metadata-invalid",
        message,
      });
    }),
);

it.effect("tells how to fix an agent description that holds an unquoted colon", () =>
  Effect.gen(function* () {
    const encoded =
      '---\nname: reviewer\ndescription: Use it for reviews. Examples: user: "Review this"\n---';
    const error = yield* Effect.flip(parseAgentDocument({ fileStem: "reviewer", encoded }));
    expect(error.code).toBe("agent-frontmatter-invalid");
    expect(error.message).toMatch(
      /^The frontmatter is not valid YAML: .+\. Quote a value that holds ": ", or write it as a block scalar\.$/,
    );
  }),
);

it.effect.each([
  ["---\ndescription: Reviews\n---", "name"],
  ["---\nname: [reviewer]\ndescription: Reviews\n---", "name"],
  ["---\nname: reviewer\ndescription: ''\n---", "description"],
  ["---\nname: reviewer\ndescription: Reviews\nmetadata: invalid\n---", "metadata"],
] as const)("names the field the agent %j gets wrong", ([encoded, field]) =>
  Effect.gen(function* () {
    expect(yield* Effect.flip(parseAgentDocument({ fileStem: "reviewer", encoded }))).toMatchObject(
      { field },
    );
  }),
);

it.effect("reads an independent global activation policy without changing project activation", () =>
  Effect.gen(function* () {
    const parsed = yield* parseSkillDocument({
      directoryName: "example",
      encoded: skillText("example", {
        description: "Example",
        tack: ["activation: opt-in", "user-activation: default"],
        body: "",
      }),
    });
    expect(parsed).toMatchObject({ activation: "opt-in", userActivation: "default" });
  }),
);

it.effect("rejects an invalid global activation policy", () =>
  Effect.gen(function* () {
    const result = yield* Effect.flip(
      parseSkillDocument({
        directoryName: "example",
        encoded: skillText("example", {
          description: "Example",
          tack: ["user-activation: always"],
          body: "",
        }),
      }),
    );
    expect(result).toMatchObject({ code: "skill-metadata-schema-invalid" });
  }),
);

it.effect("refuses a dependency with an unknown key", () =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(
      parseCommandDocument(
        "---\nmetadata:\n  tack: |\n    version: 1\n    dependencies:\n      - kind: skill\n        name: review\n        extra: true\n---\n",
      ),
    );
    expect(error).toMatchObject({ code: "command-metadata-invalid" });
  }),
);

it.effect.each(["true", "false", "yes"])(
  "refuses a dependency edge that still carries optional: %s",
  (value) =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(
        parseSkillDocument({
          directoryName: "example",
          encoded: skillText("example", {
            description: "Example",
            tack: [
              "dependencies:",
              "  - kind: skill",
              "    name: review",
              `    optional: ${value}`,
            ],
            body: "",
          }),
        }),
      );
      expect(error).toMatchObject({
        code: "skill-metadata-dependency-invalid",
        field: "dependencies.optional",
        message: "Dependency edges no longer take `optional`: remove it, or remove the edge.",
      });
    }),
);

it.effect("refuses a key repeated in SKILL.md frontmatter, at both of its lines in the file", () =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(
      parseSkillDocument({
        directoryName: "example",
        encoded: "---\nname: example\ndescription: One\ndescription: Two\n---\nBody\n",
      }),
    );
    expect(error).toMatchObject({
      code: "skill-frontmatter-yaml-malformed",
      message: 'The key "description" appears twice, at lines 3 and 4. Keep one of them.',
    });
  }),
);
