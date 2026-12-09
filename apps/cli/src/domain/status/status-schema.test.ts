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
  descriptionsOf,
  statusPayload,
  type StatusReport,
} from "./status-schema.ts";
import { adapterIds } from "../adapters/adapter.ts";
import type { AdapterId } from "../adapters/adapter-schema.ts";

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

/** The trouble fixture's matching link of `planner` for claude, to derive other links from. */
const claudePlannerOf = (report: StatusReport) => {
  const claudePlanner = report.destinations.find(
    (destination) =>
      destination.adapter === "claude" && destination.desired[0]?.address.name === "planner",
  );
  if (claudePlanner === undefined) throw new Error("The fixture links planner for claude.");
  return claudePlanner;
};

it("counts each adapter's distinct matching skills and adds up their description characters", () => {
  const report = Schema.decodeUnknownSync(StatusReportSchema)(fixture);
  // Every skill's description has as many characters as its name, but `planner`'s has 1,000.
  const skills = report.destinations
    .flatMap(({ desired }) => desired)
    .flatMap(({ address }) =>
      address.kind === "skill"
        ? [
            {
              address,
              description: address.name === "planner" ? "p".repeat(1000) : address.name,
              frontmatter: {},
            },
          ]
        : [],
    );
  const claudePlanner = claudePlannerOf(report);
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
    descriptionsOf(["codex", "claude", "cursor"], [...report.destinations, secondRoot], skills),
  ).toEqual([
    { adapter: "codex", agents: 0, characters: characters("codex"), skills: 5 },
    { adapter: "claude", agents: 0, characters: characters("claude"), skills: 5 },
    { adapter: "cursor", agents: 0, characters: 0, skills: 0 },
  ]);
  // A drifted link is not counted: the trouble fixture drifts `review` for codex.
  expect(names("codex")).not.toContain("review");
  // A linked skill whose description is unknown counts with no characters.
  expect(descriptionsOf(["claude"], report.destinations, [])).toEqual([
    { adapter: "claude", agents: 0, characters: 0, skills: 5 },
  ]);
});

it("counts linked agents and leaves out a skill the adapter's harness keeps from the model", () => {
  const claudePlanner = claudePlannerOf(Schema.decodeUnknownSync(StatusReportSchema)(fixture));
  const [desired] = claudePlanner.desired;
  if (desired?.address.kind !== "skill") throw new Error("The planner link selects a skill.");
  const address = desired.address;
  const manual = { ...address, name: "manual" };
  const reviewer = { ...address, kind: "agent" as const, name: "reviewer" };
  const linkOf = (adapter: AdapterId, linked: typeof address | typeof reviewer) => ({
    ...claudePlanner,
    adapter,
    desired: [{ ...desired, adapter, address: linked }],
    destinationPath: `/work/.${adapter}/${linked.kind}/${linked.name}`,
  });
  const entries = [
    { address, description: "plans", frontmatter: {} },
    {
      address: manual,
      description: "run by hand",
      frontmatter: { "disable-model-invocation": true },
    },
    { address: reviewer, description: "reviews", frontmatter: {} },
  ];
  const destinations = adapterIds.flatMap((adapter) => [
    linkOf(adapter, address),
    linkOf(adapter, manual),
    ...(adapter === "claude" ? [linkOf(adapter, reviewer)] : []),
  ]);
  const hidden = { agents: 0, characters: "plans".length, skills: 1 };
  const kept = { agents: 0, characters: "plans".length + "run by hand".length, skills: 2 };

  expect(descriptionsOf(adapterIds, destinations, entries)).toEqual([
    {
      adapter: "claude",
      agents: 1,
      characters: "plans".length + "reviews".length,
      skills: 1,
    },
    { adapter: "cline", ...kept },
    { adapter: "codex", ...kept },
    { adapter: "copilot", ...kept },
    { adapter: "cursor", ...hidden },
    { adapter: "gemini", ...kept },
    { adapter: "opencode", ...hidden },
    { adapter: "pi", ...hidden },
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
