import { skillText } from "#test/support/source-tree.ts";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import {
  parseAgentDocument,
  parseHookDocument,
  parseSkillDocument,
} from "./resource-frontmatter.ts";

it.effect("reads an agent's name, description, other keys and Tack metadata", () =>
  Effect.gen(function* () {
    const agent = yield* parseAgentDocument({
      fileStem: "reviewer",
      encoded:
        "---\nname: reviewer\ndescription: Reviews a diff\ntools: Read, Grep\nmodel: inherit\nmetadata:\n  tack: |\n    version: 1\n    activation: opt-in\n    dependencies:\n      - team:skill:review\n---\nYou review diffs.\n",
    });
    expect(agent).toEqual({
      activation: "opt-in",
      dependencies: [{ kind: "skill", name: "review", source: "team" }],
      projects: [],
      description: "Reviews a diff",
      name: "reviewer",
      frontmatter: {
        name: "reviewer",
        description: "Reviews a diff",
        tools: "Read, Grep",
        model: "inherit",
        metadata: {
          tack: "version: 1\nactivation: opt-in\ndependencies:\n  - team:skill:review\n",
        },
      },
    });
  }),
);

/** One way an agent file is refused, and what the refusal says: a row leaves out what it does not assert. */
type AgentRefusal = {
  readonly encoded: string;
  readonly code: string;
  readonly field?: string;
  readonly message?: string;
};

/** The frontmatter of the agent `reviewer`, with these lines after its name. */
const reviewer = (lines: string) => `---\nname: reviewer\n${lines}\n---`;

it.effect.each<AgentRefusal>([
  { encoded: "Plain markdown", code: "agent-frontmatter-missing" },
  { encoded: "---\nname: reviewer\ndescription: Reviews", code: "agent-frontmatter-missing" },
  { encoded: "---\n[broken\n---", code: "agent-frontmatter-invalid" },
  { encoded: reviewer("name: critic\ndescription: Reviews"), code: "agent-frontmatter-invalid" },
  { encoded: "---\n- scalar\n---", code: "agent-frontmatter-invalid" },
  {
    encoded: "---\ndescription: Reviews\n---",
    code: "agent-frontmatter-invalid",
    field: "name",
  },
  {
    encoded: "---\nname: 42\ndescription: Reviews\n---",
    code: "agent-frontmatter-invalid",
    field: "name",
    message: expect.stringMatching(/Quote a name made of digits\.$/),
  },
  {
    encoded: reviewer(""),
    code: "agent-frontmatter-invalid",
    field: "description",
    message: expect.stringContaining("a non-empty description. description: "),
  },
  {
    encoded: reviewer("description: ''"),
    code: "agent-frontmatter-invalid",
    field: "description",
  },
  {
    encoded: reviewer("description: '   '"),
    code: "agent-frontmatter-invalid",
    field: "description",
  },
  {
    encoded: "---\nname: [reviewer]\ndescription: Reviews\n---",
    code: "agent-frontmatter-invalid",
    field: "name",
  },
  {
    encoded: "---\nname: critic\ndescription: Reviews\n---",
    code: "agent-name-mismatch",
    field: "name",
    message:
      "The agent name must match its filename: rename the file to critic.md or set name: reviewer.",
  },
  {
    encoded: "---\nname: Code Critic\ndescription: Reviews\n---",
    code: "agent-name-mismatch",
    message: "The agent name must match its filename: set name: reviewer.",
  },
  {
    encoded: reviewer("description: Reviews\nmetadata: invalid"),
    code: "agent-metadata-invalid",
    field: "metadata",
    message: "The frontmatter's `metadata` must be a mapping.",
  },
  {
    encoded: reviewer("description: Reviews\nmetadata:\n  tack: 3"),
    code: "agent-metadata-invalid",
    message: "The frontmatter's `metadata.tack` must be a string.",
  },
  {
    encoded: reviewer("description: Reviews\nmetadata:\n  tack: |\n    version: 99"),
    code: "agent-metadata-invalid",
  },
])("quarantines the agent $encoded as $code", (refusal) =>
  Effect.gen(function* () {
    const { encoded, ...expected } = refusal;
    expect(yield* Effect.flip(parseAgentDocument({ fileStem: "reviewer", encoded }))).toMatchObject(
      expected,
    );
  }),
);

it.effect("reads an agent whose description passes the 1,024 characters of a skill's", () =>
  Effect.gen(function* () {
    // Its source warns about it; the catalog keeps the agent, so it stays linked.
    const description = "x".repeat(1025);
    const parsed = yield* parseAgentDocument({
      fileStem: "writer",
      encoded: `---\nname: writer\ndescription: ${description}\n---`,
    });
    expect(parsed.description).toBe(description);
  }),
);

it.effect("tells how to fix an agent description that holds an unquoted colon", () =>
  Effect.gen(function* () {
    const encoded =
      '---\nname: reviewer\ndescription: Use it for reviews. Examples: user: "Review this"\n---';
    const error = yield* Effect.flip(parseAgentDocument({ fileStem: "reviewer", encoded }));
    expect(error.code).toBe("agent-frontmatter-invalid");
    // The colon is on line 3 of the file, the second line of the frontmatter.
    expect(error.message).toMatch(
      /^The frontmatter is not valid YAML: .+ at line 3, column \d+\. A usual cause is a value that holds ": " without quotes: quote it, or write it as a block scalar\.$/,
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

/** Parses a skill whose Tack metadata lists `dependencies`, one YAML line each. */
const parseDependencies = (...dependencies: ReadonlyArray<string>) =>
  parseSkillDocument({
    directoryName: "example",
    encoded: skillText("example", {
      description: "Example",
      tack: ["dependencies:", ...dependencies.map((dependency) => `  - ${dependency}`)],
      body: "",
    }),
  });

it.effect("reads each dependency as the source, kind and name of its reference", () =>
  Effect.gen(function* () {
    expect(
      (yield* parseDependencies("team:skill:review", "tools:agent:reviewer")).dependencies,
    ).toEqual([
      { kind: "skill", name: "review", source: "team" },
      { kind: "agent", name: "reviewer", source: "tools" },
    ]);
  }),
);

it.effect.each([
  [
    "a mapping",
    "{kind: skill, name: review, source: team}",
    '{"kind":"skill","name":"review","source":"team"}',
  ],
  ["a bare name", "review", "review"],
  ["no source", "skill:review", "skill:review"],
  ["a fourth part", "team:skill:review:extra", "team:skill:review:extra"],
  ["an unknown kind", "team:widget:review", "team:widget:review"],
  ["a kind Tack does not deliver", "team:command:review", "team:command:review"],
  ["a name that is not portable", "team:skill:Review", "team:skill:Review"],
  [
    "a registration ID for its source",
    "00000000-0000-4000-8000-000000000001:skill:review",
    "00000000-0000-4000-8000-000000000001:skill:review",
  ],
] as const)("refuses a dependency with %s", ([_case, dependency, shown]) =>
  Effect.gen(function* () {
    expect(yield* Effect.flip(parseDependencies(dependency))).toMatchObject({
      code: "skill-metadata-dependency-invalid",
      field: "dependencies",
      message: `Dependency ${shown} is not a source:kind:name reference with a source label, such as team:skill:git.`,
    });
  }),
);

it.effect.each(["docs", "script"])("refuses a dependency on a %s, which no edge can name", (kind) =>
  Effect.gen(function* () {
    expect(yield* Effect.flip(parseDependencies(`team:${kind}:review`))).toMatchObject({
      code: "skill-metadata-dependency-kind-unsupported",
      message: "Only skill and agent dependency kinds are supported.",
    });
  }),
);

it.effect("refuses a dependency listed twice, and a list that is not a list", () =>
  Effect.gen(function* () {
    expect(
      yield* Effect.flip(parseDependencies("team:skill:review", "team:skill:review")),
    ).toMatchObject({ code: "skill-metadata-dependency-duplicate" });
    const scalar = yield* Effect.flip(
      parseSkillDocument({
        directoryName: "example",
        encoded: skillText("example", { tack: ["dependencies: team:skill:review"], body: "" }),
      }),
    );
    expect(scalar).toMatchObject({
      code: "skill-metadata-dependency-invalid",
      message: "Tack metadata dependencies must be a list.",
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

const hookFile = (fields: Record<string, unknown>) =>
  JSON.stringify({
    description: "Adds pending review batches to the next turn.",
    hooks: { UserPromptSubmit: [{ hooks: [{ type: "command", command: "tack docs review" }] }] },
    ...fields,
  });

it.effect("reads a hook untranslated, opt-in until its Tack metadata says otherwise", () =>
  Effect.gen(function* () {
    const hooks = {
      UserPromptSubmit: [{ hooks: [{ type: "command", command: "tack docs review" }] }],
      AnEventTackDoesNotKnow: [{ matcher: "*", hooks: [{ type: "prompt", prompt: "Check" }] }],
    };
    expect(yield* parseHookDocument(hookFile({ hooks }))).toEqual({
      activation: "opt-in",
      dependencies: [],
      description: "Adds pending review batches to the next turn.",
      hooks,
      projects: [],
    });
    expect(
      yield* parseHookDocument(
        hookFile({ metadata: { tack: "version: 1\nactivation: default\nprojects: [app]\n" } }),
      ),
    ).toMatchObject({ activation: "default", projects: ["app"] });
  }),
);

it.effect.each([
  { encoded: "{", code: "hook-file-invalid" },
  { encoded: "[]", code: "hook-file-invalid" },
  { encoded: hookFile({ description: " " }), code: "hook-file-invalid" },
  { encoded: hookFile({ hooks: {} }), code: "hook-file-invalid" },
  { encoded: hookFile({ hooks: { Stop: [] } }), code: "hook-file-invalid" },
  { encoded: hookFile({ hooks: { Stop: ["say done"] } }), code: "hook-file-invalid" },
  { encoded: hookFile({ model: "opus" }), code: "hook-file-invalid" },
  { encoded: hookFile({ metadata: { tack: 3 } }), code: "hook-metadata-invalid" },
  { encoded: hookFile({ metadata: { tack: "version: 99" } }), code: "hook-metadata-invalid" },
])("quarantines the hook $encoded as $code", ({ encoded, code }) =>
  Effect.gen(function* () {
    expect((yield* Effect.flip(parseHookDocument(encoded))).code).toBe(code);
  }),
);

// Claude Code drops these keys at its next write, after which the group is no longer Tack's.
it.effect.each([
  [
    { Stop: [{ id: "tack", hooks: [{ type: "command", command: "x" }] }] },
    "group 1 of Stop has the key id",
  ],
  [{ Stop: [{ matcher: "*", hooks: [] }] }, "group 1 of Stop has no list of handlers under hooks"],
  [
    { Stop: [{ hooks: [{ type: "shell", command: "x" }] }] },
    "handler 1 of group 1 of Stop is not one of the types command, prompt, agent, http, or mcp_tool",
  ],
  [
    {
      Stop: [
        {
          hooks: [
            { type: "command", command: "x" },
            { type: "command", command: "y", env: {} },
          ],
        },
      ],
    },
    "handler 2 of group 1 of Stop has the key env, which Claude Code drops",
  ],
  [{ Stop: [{ hooks: [{ type: "prompt", prompt: "x", command: "y" }] }] }, "has the key command"],
  [{ Stop: [{ hooks: ["say done"] }] }, "handler 1 of group 1 of Stop is not one of the types"],
  // A type named like a member every object inherits is no handler type either.
  [{ Stop: [{ hooks: [{ type: "constructor" }] }] }, "handler 1 of group 1 of Stop is not one"],
  [{ Stop: [{ hooks: [{ type: "toString" }] }] }, "handler 1 of group 1 of Stop is not one"],
  [{ Stop: [{ hooks: [{ type: "__proto__" }] }] }, "handler 1 of group 1 of Stop is not one"],
] as const)("refuses a group Claude Code would rewrite: %j", ([hooks, part]) =>
  Effect.gen(function* () {
    expect(yield* Effect.flip(parseHookDocument(hookFile({ hooks })))).toMatchObject({
      code: "hook-file-invalid",
      message: expect.stringContaining(part),
    });
  }),
);

// Tack would round these numbers on their way to the settings file, so it refuses the hook.
const hookFileWithNumber = (number: string) =>
  hookFile({
    hooks: {
      Stop: [{ hooks: [{ type: "mcp_tool", server: "s", tool: "t", input: { id: "ID" } }] }],
    },
  }).replace('"ID"', number);

it.effect.each(["9007199254740993", "0.1234567890123456789", "1e400", "1e-400", "-1e-400"])(
  "refuses a hook whose number %s Tack cannot keep as it is",
  (number) =>
    Effect.gen(function* () {
      const encoded = hookFileWithNumber(number);
      expect(yield* Effect.flip(parseHookDocument(encoded))).toMatchObject({
        code: "hook-file-invalid",
        message: `Tack cannot keep the number ${number} at .hooks.Stop[0].hooks[0].input.id without changing its value. Use a number JavaScript can hold.`,
      });
    }),
);

// JavaScript holds -0; only writing it drops the sign, and the value stays zero.
it.effect.each(["-0", "-0.0", "-0e5"])("reads a hook whose number is %s", (number) =>
  Effect.gen(function* () {
    const { hooks } = yield* parseHookDocument(hookFileWithNumber(number));
    expect(hooks).toEqual({
      Stop: [{ hooks: [{ type: "mcp_tool", server: "s", tool: "t", input: { id: -0 } }] }],
    });
  }),
);

it.effect("keeps every key Claude Code's schema keeps for each handler type", () =>
  Effect.gen(function* () {
    const hooks = {
      PreToolUse: [
        {
          matcher: "Bash",
          hooks: [
            { type: "command", command: "x", timeout: 5, async: true, if: "Bash(git *)", args: [] },
            { type: "http", url: "https://example.com", headers: {}, statusMessage: "Checking" },
            { type: "mcp_tool", server: "s", tool: "t", input: {}, onFailure: "block" },
            { type: "agent", prompt: "Check", model: "haiku" },
          ],
        },
      ],
    };
    expect(yield* parseHookDocument(hookFile({ hooks }))).toMatchObject({ hooks });
  }),
);
