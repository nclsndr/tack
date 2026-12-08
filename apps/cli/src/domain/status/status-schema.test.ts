import { expect, it } from "@effect/vitest";
import { Schema } from "effect";
import { readFileSync } from "node:fs";
import { reportPendingRemoval } from "../links/pending-removal-schema.ts";
import {
  StatusNamespaceSchema,
  StatusPayloadSchema,
  StatusProjectRootSchema,
  StatusProjectSchema,
  StatusReportSchema,
  skillDescriptionsOf,
  statusPayload,
} from "./status-schema.ts";

/** The raw JSON of a complete status report with drift, as `doctor` reads it. */
const fixture: unknown = JSON.parse(
  readFileSync(
    new URL("../../../test/fixtures/status-report-trouble.json", import.meta.url),
    "utf8",
  ),
);
const record = (value: unknown): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error("Expected an object");
  return Object.fromEntries(Object.entries(value));
};
const list = (value: unknown): ReadonlyArray<unknown> => {
  if (!Array.isArray(value)) throw new Error("Expected a list");
  return value;
};
const firstNamespace = () => record(list(record(fixture)["namespaces"])[0]);

const root = (path: string) => ({ health: "healthy", lifecycle: "active", path });

it.each([
  [
    "a healthy root that carries an issue",
    { ...root("/work/demo"), issue: { code: "root-missing", message: "gone" } },
    "Project-root health and issue must agree.",
  ],
  [
    "an unhealthy root without an issue",
    { ...root("/work/demo"), health: "unhealthy" },
    "Project-root health and issue must agree.",
  ],
  [
    "a missing root whose issue is not root-missing",
    {
      ...root("/work/demo"),
      health: "missing",
      issue: { code: "root-not-directory", message: "a file" },
    },
    "Missing roots must retain the root-missing issue.",
  ],
])("refuses %s", (_case, candidate, message) => {
  expect(() => Schema.decodeUnknownSync(StatusProjectRootSchema)(candidate)).toThrow(message);
});

it("refuses project roots out of canonical order", () => {
  const project = {
    ...record(list(record(fixture)["projects"])[0]),
    roots: [root("/work/b"), root("/work/a")],
  };

  expect(() => Schema.decodeUnknownSync(StatusProjectSchema)(project)).toThrow(
    "Status project roots must use unique canonical code-unit ordering.",
  );
});

it("accepts the reported namespace as recorded", () => {
  expect(() => Schema.decodeUnknownSync(StatusNamespaceSchema)(firstNamespace())).not.toThrow();
});

it("refuses namespace choices that belong to another namespace", () => {
  const namespace = firstNamespace();
  const choices = list(namespace["choices"]).map((choice) => ({
    ...record(choice),
    namespace: { _tag: "user" },
  }));

  expect(() => Schema.decodeUnknownSync(StatusNamespaceSchema)({ ...namespace, choices })).toThrow(
    "Status namespace choices must belong to the reported namespace.",
  );
});

it("refuses desired namespace addresses that repeat", () => {
  const namespace = firstNamespace();
  const desired = list(namespace["desired"]);

  expect(() =>
    Schema.decodeUnknownSync(StatusNamespaceSchema)({
      ...namespace,
      desired: [desired[0], ...desired],
    }),
  ).toThrow("Desired status addresses must use unique canonical ordering.");
});

it("refuses a selection that belongs to another namespace", () => {
  const namespace = firstNamespace();
  const selection = { ...record(namespace["selection"]), namespace: { _tag: "user" } };

  expect(() =>
    Schema.decodeUnknownSync(StatusNamespaceSchema)({ ...namespace, selection }),
  ).toThrow("Status selection must belong to the reported namespace.");
});

it("publishes a destination's owed removal and sharing, and no address when nothing names it", () => {
  const report = Schema.decodeUnknownSync(StatusReportSchema)(fixture);
  const [first, ...rest] = report.destinations;
  if (first?.evidence === undefined) throw new Error("Expected a recorded destination");
  const { evidence, ...unrecorded } = first;
  const sharing = {
    adapters: ["claude", "codex"],
    directory: "/work/demo/.agents/skills",
    physicalDirectory: "/work/demo/.claude/skills",
    role: "shared",
    writer: "claude",
  } as const;
  const pendingRemoval = reportPendingRemoval({ cause: "clean", evidence });

  const [published] = statusPayload({
    ...report,
    destinations: [{ ...unrecorded, desired: [], pendingRemoval, sharing }, ...rest],
  }).destinations;

  expect(published).not.toHaveProperty("address");
  expect(published?.pendingRemoval).toEqual(pendingRemoval);
  expect(published?.sharing).toEqual(sharing);
});

it("counts each adapter's distinct matching skills and adds up their description characters", () => {
  const report = Schema.decodeUnknownSync(StatusReportSchema)(fixture);
  // Every skill's description has as many characters as its name, but `planner`'s has 1,000.
  const skills = report.destinations
    .flatMap(({ desired }) => desired)
    .flatMap(({ address }) =>
      address.kind === "skill"
        ? [{ address, description: address.name === "planner" ? "p".repeat(1000) : address.name }]
        : [],
    );
  const claudePlanner = report.destinations.find(
    (destination) =>
      destination.adapter === "claude" && destination.desired[0]?.address.name === "planner",
  );
  if (claudePlanner === undefined) throw new Error("The fixture links planner for claude.");
  // The same skill linked in a second root counts once.
  const secondRoot = { ...claudePlanner, destinationPath: "/work/other/.claude/skills/planner" };
  const names = (adapter: string) =>
    report.destinations.flatMap((destination) => {
      const name = destination.desired[0]?.address.name ?? "";
      return destination._tag === "matching" && destination.adapter === adapter ? [name] : [];
    });
  const characters = (adapter: string) =>
    names(adapter).reduce((total, name) => total + (name === "planner" ? 1000 : name.length), 0);

  expect(
    skillDescriptionsOf(
      ["codex", "claude", "cursor"],
      [...report.destinations, secondRoot],
      skills,
    ),
  ).toEqual([
    { adapter: "codex", characters: characters("codex"), skills: 5 },
    { adapter: "claude", characters: characters("claude"), skills: 5 },
    { adapter: "cursor", characters: 0, skills: 0 },
  ]);
  // A drifted link is not counted: the trouble fixture drifts `review` for codex.
  expect(names("codex")).not.toContain("review");
  // A linked skill whose description is unknown counts with no characters.
  expect(skillDescriptionsOf(["claude"], report.destinations, [])).toEqual([
    { adapter: "claude", characters: 0, skills: 5 },
  ]);
});

it("refuses published destinations out of canonical order", () => {
  const payload = statusPayload(Schema.decodeUnknownSync(StatusReportSchema)(fixture));

  expect(() =>
    Schema.decodeUnknownSync(StatusPayloadSchema)({
      ...payload,
      destinations: [...payload.destinations].reverse(),
    }),
  ).toThrow("Status destinations must use unique canonical code-unit ordering.");
});
