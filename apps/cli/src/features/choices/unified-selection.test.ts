import { expect, it } from "@effect/vitest";
import { Schema } from "effect";
import {
  resolveInitialSelection,
  resolveNamespaceSelection,
} from "../../domain/choices/selection.ts";
import {
  resolveDependencyClosure,
  selectedDependencyAddresses,
} from "../../domain/choices/dependency-resolution.ts";
import {
  SelectableAddressSchema,
  type LinkableCatalogEntry,
} from "../../domain/sources/catalog-schema.ts";

const namespace = { _tag: "project", projectName: "project" } as const;
/** The one source every resource of these tests comes from, labelled `source`. */
const sources = [
  {
    registration: { id: "00000000-0000-4000-8000-000000000001", canonicalPath: "/source" },
    status: "healthy" as const,
    label: "source",
    labelOrigin: "declared" as const,
    dependsOn: [],
  },
];
/** The edge to a resource, as its metadata writes `source:kind:name`. */
const edgeTo = ({ address }: LinkableCatalogEntry) => [
  { kind: address.kind, name: address.name, source: "source" },
];
const resource = (kind: "skill" | "agent", name: string): LinkableCatalogEntry => {
  const common = {
    activation: "default" as const,
    address: { kind, name, sourceRegistrationId: "00000000-0000-4000-8000-000000000001" },
    dependencies: [],
    projects: [],
    directoryPath: `/source/${kind}/${name}`,
    sourcePath: "/source",
    sourceRegistrationId: "00000000-0000-4000-8000-000000000001",
  };
  return kind === "skill"
    ? {
        ...common,
        address: { ...common.address, kind },
        description: name,
        frontmatter: { name, description: name },
        skillFilePath: `${common.directoryPath}/SKILL.md`,
      }
    : {
        ...common,
        address: { ...common.address, kind },
        description: name,
        frontmatter: { name, description: name },
        filePath: `${common.directoryPath}.md`,
      };
};

it("refuses a script as a selectable address", () => {
  expect(() =>
    Schema.decodeUnknownSync(SelectableAddressSchema)({
      kind: "script",
      name: "run",
    }),
  ).toThrow();
});

it("applies independent agent activation, compatibility, and choice precedence", () => {
  const agent = { ...resource("agent", "review"), projects: ["other"] };
  for (const decision of [undefined, "include", "exclude"] as const) {
    const selected = resolveInitialSelection({
      entries: [agent],
      namespace,
      choices: decision === undefined ? [] : [{ namespace, address: agent.address, decision }],
    });
    expect(selected.decisions[0]).toMatchObject(
      decision === "include"
        ? { _tag: "selected", compatibility: "forced", reason: "include" }
        : {
            _tag: "not-selected",
            reason: decision === "exclude" ? "exclude" : "project-incompatible",
          },
    );
  }
  const global = resolveInitialSelection({
    entries: [agent],
    namespace: { _tag: "user" },
    choices: [],
  });
  expect(global.decisions[0]).toMatchObject({ _tag: "not-selected", reason: "opt-in" });
  const globalDefault = resolveInitialSelection({
    entries: [{ ...agent, userActivation: "default" }],
    namespace: { _tag: "user" },
    choices: [],
  });
  expect(globalDefault.decisions[0]).toMatchObject({ _tag: "selected", reason: "default" });
});

it("closes mixed skill-agent cycles", () => {
  const skill = resource("skill", "review");
  const agent = resource("agent", "review");
  const entries = [
    { ...skill, dependencies: edgeTo(agent) },
    { ...agent, activation: "opt-in" as const, dependencies: edgeTo(skill) },
  ];
  const initialSelection = resolveInitialSelection({ entries, namespace, choices: [] });
  const required = resolveDependencyClosure({
    entries,
    initialSelection,
    quarantined: [],
    sources,
  });
  expect(required.groups).toEqual([{ _tag: "selected", members: [agent.address, skill.address] }]);
  const excluded = resolveInitialSelection({
    entries,
    namespace,
    choices: [{ namespace, address: agent.address, decision: "exclude" }],
  });
  const blocked = resolveDependencyClosure({
    entries,
    initialSelection: excluded,
    quarantined: [],
    sources,
  });
  expect(selectedDependencyAddresses(blocked)).toEqual([]);
  expect(blocked.groups[0]).toMatchObject({
    _tag: "blocked",
    blockers: [{ _tag: "required-excluded", dependency: edgeTo(agent)[0] }],
  });
});

it("composes initial selection and dependency closure once per namespace", () => {
  const skill = resource("skill", "review");
  const extra = resource("agent", "extra");
  const entries = [
    { ...skill, dependencies: edgeTo(extra) },
    { ...extra, activation: "opt-in" as const },
  ];
  const choices = [{ namespace, address: skill.address, decision: "include" as const }];
  const selection = resolveInitialSelection({ entries, namespace, choices });
  expect(
    resolveNamespaceSelection({
      catalog: { entries, quarantined: [], sources },
      choices,
      layers: [],
      namespace,
    }),
  ).toEqual({
    resolution: resolveDependencyClosure({
      entries,
      initialSelection: selection,
      quarantined: [],
      sources,
    }),
    selection,
  });
});
