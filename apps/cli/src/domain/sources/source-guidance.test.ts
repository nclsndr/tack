import { expect, it } from "vitest";
import { agentSkillLimits } from "./catalog-schema.ts";
import {
  agentDescriptionWarnings,
  guidanceBodiesLimit,
  guidanceBodyLimit,
  guidanceLimitWarnings,
  guidanceWhenLimit,
  guidanceWhens,
  guidanceWhensLimit,
  sourceDescriptionLimit,
  sourceLengthWarnings,
} from "./source-guidance.ts";

const entry = (when: string, body: string) => ({ when, body });

/** The fields the limit warnings of a declaration name, in order. */
const warnedFields = (...declaration: Parameters<typeof guidanceLimitWarnings>) =>
  guidanceLimitWarnings(...declaration).map(({ field }) => field);

it.each([
  [
    "a description",
    sourceDescriptionLimit,
    (text: string) => ({ description: text }),
    "description",
  ],
  [
    "a when line",
    guidanceWhenLimit,
    (text: string) => ({ guidance: [entry(text, "b")] }),
    "guidance[0].when",
  ],
  [
    "a body",
    guidanceBodyLimit,
    (text: string) => ({ guidance: [entry("w", text)] }),
    "guidance[0].body",
  ],
] as const)(
  "takes %s up to its limit, and warns at its field past it",
  (_case, limit, declaration, field) => {
    expect(warnedFields(declaration("d".repeat(limit)))).toEqual([]);
    expect(guidanceLimitWarnings(declaration("d".repeat(limit + 1)))).toMatchObject([
      { code: "source-guidance-long", field },
    ]);
  },
);

it("counts a body in the UTF-8 bytes an agent reads, not in characters", () => {
  // Four bytes each.
  expect(warnedFields({ guidance: [entry("w", "🙂".repeat(guidanceBodyLimit / 4))] })).toEqual([]);
  expect(
    warnedFields({ guidance: [entry("w", `${"🙂".repeat(guidanceBodyLimit / 4)}b`)] }),
  ).toEqual(["guidance[0].body"]);
});

it("measures the when lines as the guidance skill's description joins them, separators included", () => {
  expect(
    guidanceWhens([entry("Before  you\nedit.", "b"), entry("API changes.", "b"), entry("x", "b")]),
  ).toBe("before you edit; API changes; x");
  // Sixty lines of six characters are 360 characters, and 478 once joined: past the limit.
  const many = Array.from({ length: 60 }, (_, index) =>
    entry(`when${`${index}`.padStart(2, "0")}`, "b"),
  );
  expect(guidanceLimitWarnings({ guidance: many })).toEqual([
    {
      code: "source-guidance-long",
      field: "guidance",
      message: `The when lines take 478 characters in all as the guidance skill's description joins them, with 2 for each "; " between two (${many.map((_, index) => `guidance[${index}]: 6`).join(", ")}), over the ${guidanceWhensLimit} they take together: shorten them, or merge some.`,
    },
  ]);
});

it("takes the when lines and the bodies of a source up to their limits together, and warns past them", () => {
  // Three lines and the two separators between them fill the limit.
  const whens = 119;
  const last = guidanceWhensLimit - 4 - 2 * whens;
  const bodies = guidanceBodiesLimit / 2;
  const atLimits = [
    entry("w".repeat(whens), "b".repeat(bodies)),
    entry("w".repeat(whens), "b".repeat(bodies)),
    entry("w".repeat(last), "b"),
  ];
  expect(warnedFields({ guidance: atLimits.slice(0, 2) })).toEqual([]);
  expect(
    warnedFields({ guidance: [...atLimits.slice(0, 2), entry("w".repeat(last), "")] }),
  ).toEqual([]);
  expect(guidanceLimitWarnings({ guidance: atLimits })).toEqual([
    {
      code: "source-guidance-long",
      field: "guidance",
      message: `The bodies have ${guidanceBodiesLimit + 1} bytes in all (guidance[0]: ${bodies}, guidance[1]: ${bodies}, guidance[2]: 1), over the ${guidanceBodiesLimit} they take together: shorten them.`,
    },
  ]);
  expect(
    guidanceLimitWarnings({
      guidance: [...atLimits.slice(0, 2), entry("w".repeat(last + 1), "")].map((one) => ({
        ...one,
        body: "b",
      })),
    }),
  ).toEqual([
    {
      code: "source-guidance-long",
      field: "guidance",
      message: `The when lines take ${guidanceWhensLimit + 1} characters in all as the guidance skill's description joins them, with 2 for each "; " between two (guidance[0]: ${whens}, guidance[1]: ${whens}, guidance[2]: ${last + 1}), over the ${guidanceWhensLimit} they take together: shorten them, or merge some.`,
    },
  ]);
});

it("names the size and the limit of a field past it, and what to do", () => {
  expect(
    guidanceLimitWarnings({
      description: "d".repeat(161),
      guidance: [entry("w".repeat(121), "b".repeat(1025))],
    }).map(({ message }) => message),
  ).toEqual([
    "The description has 161 characters, over the 160 a source description takes: keep it to one sentence that names what the source holds.",
    "This when has 121 characters, over the 120 one takes: say in one short line when the guidance applies.",
    "This body has 1025 bytes, over the 1024 one takes: keep only what agents need, and move the rest to a skill or a doc of the source.",
  ]);
});

it("reports each length warning of a source with the source and field it concerns, and leaves the others out", () => {
  const registration = { id: "00000000-0000-4000-8000-000000000001", canonicalPath: "/srv/team" };
  const [agent] = agentDescriptionWarnings({
    name: "writer",
    path: "/srv/team/agents/writer.md",
    description: "d".repeat(agentSkillLimits.description + 1),
  });
  expect(
    sourceLengthWarnings([
      {
        registration,
        warnings: [
          { code: "source-declares-no-resources", message: "Nothing." },
          { code: "source-guidance-long", field: "description", message: "Too long." },
          ...(agent === undefined ? [] : [agent]),
        ],
      },
      { registration },
    ]),
  ).toEqual([
    {
      code: "source-guidance-long",
      message: "The tack.yaml of the source at /srv/team (description): Too long.",
      severity: "warning",
      details: {
        sourceRegistrationId: registration.id,
        sourcePath: registration.canonicalPath,
        field: "description",
      },
    },
    {
      code: "agent-description-long",
      message: `The agent writer at /srv/team/agents/writer.md has a description of 1025 characters, over the 1024 of a skill description. Tack still links it: shorten it to when to use the agent, as harnesses read every agent's description.`,
      severity: "warning",
      details: {
        sourceRegistrationId: registration.id,
        sourcePath: registration.canonicalPath,
        field: "description",
        agent: "writer",
        path: "/srv/team/agents/writer.md",
      },
    },
  ]);
});

it.each([
  { length: agentSkillLimits.description, warns: false },
  { length: agentSkillLimits.description + 1, warns: true },
])("warns about an agent description of $length characters: $warns", ({ length, warns }) => {
  const description = "d".repeat(length);
  const path = "/srv/team/agents/writer.md";
  expect(agentDescriptionWarnings({ name: "writer", path, description })).toHaveLength(
    warns ? 1 : 0,
  );
});
