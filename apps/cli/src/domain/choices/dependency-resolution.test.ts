import { expect, it } from "@effect/vitest";
import { Schema } from "effect";
import type { Namespace, Choice } from "./choice-schema.ts";
import {
  DependencyResolutionSchema,
  resolutionIsUnresolved,
  resolveDependencyClosure,
  selectedDependencyAddresses,
  unresolvedDependencyEdges,
} from "./dependency-resolution.ts";
import { resolveInitialSelection } from "./selection.ts";
import type { SkillCatalogEntry, CatalogQuarantine, Catalog } from "../sources/catalog-schema.ts";

/** The address of a skill, as a catalog entry carries it. */
type SkillAddress = SkillCatalogEntry["address"];

const userNamespace = { _tag: "user" } satisfies Namespace;
const projectNamespace = { _tag: "project", projectName: "project" } satisfies Namespace;

const address = (name: string, owner: "shared" | "private" = "shared") =>
  ({
    kind: "skill",
    name,
    sourceRegistrationId:
      owner === "shared"
        ? "00000000-0000-4000-8000-000000000001"
        : "00000000-0000-4000-8000-000000000002",
  }) satisfies SkillAddress;

/** An edge to a skill of the source labelled `owner`, as metadata writes `owner:skill:name`. */
const dependency = (name: string, owner: "shared" | "private" = "shared") => ({
  kind: "skill" as const,
  name,
  source: owner,
});

const entry = (
  name: string,
  options: {
    readonly activation?: SkillCatalogEntry["activation"];
    readonly dependencies?: SkillCatalogEntry["dependencies"];
    readonly owner?: "shared" | "private";
    readonly projects?: ReadonlyArray<string>;
  } = {},
) => {
  const owner = options.owner ?? "shared";
  return {
    activation: options.activation ?? "default",
    userActivation: options.activation ?? "default",
    address: address(name, owner),
    dependencies: options.dependencies ?? [],
    description: `${name} description`,
    directoryPath: `/sources/${owner}/${name}`,
    frontmatter: { description: `${name} description`, name },
    projects: options.projects ?? [],
    skillFilePath: `/sources/${owner}/${name}/SKILL.md`,
    sourcePath: `/sources/${owner}`,
    sourceRegistrationId:
      owner === "shared"
        ? "00000000-0000-4000-8000-000000000001"
        : "00000000-0000-4000-8000-000000000002",
  } satisfies SkillCatalogEntry;
};

const choice = (
  catalogAddress: SkillAddress,
  decision: Choice["decision"],
  namespace: Namespace = userNamespace,
) => ({ address: catalogAddress, decision, namespace }) satisfies Choice;

const quarantine = (catalogAddress: SkillAddress) =>
  ({
    address: catalogAddress,
    code: "skill-frontmatter-schema-invalid",
    directoryPath: `/sources/${catalogAddress.sourceRegistrationId}/${catalogAddress.name}`,
    message: "invalid",
    skillFilePath: `/sources/${catalogAddress.sourceRegistrationId}/${catalogAddress.name}/SKILL.md`,
    sourcePath: `/sources/${catalogAddress.sourceRegistrationId}`,
    sourceRegistrationId:
      catalogAddress.sourceRegistrationId ?? "00000000-0000-4000-8000-000000000001",
  }) satisfies CatalogQuarantine;

const resolve = ({
  choices = [],
  entries,
  namespace = userNamespace,
  quarantined = [],
  sources = [source("shared"), source("private")],
}: {
  readonly choices?: ReadonlyArray<Choice>;
  readonly entries: ReadonlyArray<SkillCatalogEntry>;
  readonly namespace?: Namespace;
  readonly quarantined?: ReadonlyArray<CatalogQuarantine>;
  readonly sources?: NonNullable<Catalog["sources"]>;
}) =>
  resolveDependencyClosure({
    entries,
    initialSelection: resolveInitialSelection({ choices, entries, namespace }),
    quarantined,
    sources,
  });

const selectedNames = (result: ReturnType<typeof resolve>) =>
  selectedDependencyAddresses(result).map(
    ({ name, sourceRegistrationId }) =>
      `${sourceRegistrationId === "00000000-0000-4000-8000-000000000002" ? "private" : "shared"}/${name}`,
  );

const groupFor = (result: ReturnType<typeof resolve>, name: string) =>
  result.groups.find((group) => group.members.some((member) => member.name === name));

const source = (
  label: "shared" | "private",
  dependsOn: ReadonlyArray<string> = [],
): NonNullable<Catalog["sources"]>[number] => ({
  registration: {
    id:
      label === "shared"
        ? address("x").sourceRegistrationId
        : address("x", "private").sourceRegistrationId,
    canonicalPath: `/sources/${label}`,
  },
  status: "healthy",
  label,
  labelOrigin: "declared",
  dependsOn,
});

it("recursively acquires exact required opt-in and project-incompatible entries", () => {
  const root = entry("root", {
    dependencies: [dependency("opted"), dependency("incompatible")],
    projects: ["project"],
  });
  const opted = entry("opted", { activation: "opt-in" });
  const incompatible = entry("incompatible", { projects: ["another-project"] });

  const result = resolve({ entries: [incompatible, opted, root], namespace: projectNamespace });

  expect(selectedNames(result)).toEqual(["shared/incompatible", "shared/opted", "shared/root"]);
});

it("looks only in the source the edge names, even when its own source has the name", () => {
  const root = entry("root", { dependencies: [dependency("same", "private")] });
  const shared = entry("same", { activation: "opt-in" });
  const named = entry("same", { activation: "opt-in", owner: "private" });

  const result = resolve({
    entries: [shared, root, named],
    sources: [source("shared", ["private"]), source("private")],
  });

  expect(selectedNames(result)).toEqual(["shared/root", "private/same"]);
});

it.each([
  ["required-missing", [], []],
  ["required-quarantined", [], [quarantine(address("target"))]],
  ["required-excluded", [choice(address("target"), "exclude")], []],
] as const)("blocks a requester for an exact %s dependency", (code, choices, quarantined) => {
  const root = entry("root", { dependencies: [dependency("target")] });
  const target = entry("target");
  const entries =
    code === "required-missing" || code === "required-quarantined" ? [root] : [root, target];

  const result = resolve({ choices, entries, quarantined });

  expect(groupFor(result, "root")).toMatchObject({
    _tag: "blocked",
    blockers: [{ _tag: code, dependency: dependency("target"), requester: address("root") }],
  });
  expect(selectedNames(result)).toEqual([]);
});

it("distinguishes quarantined dependencies from missing ones only by exact address", () => {
  const root = entry("root", {
    dependencies: [dependency("target", "private")],
  });

  const result = resolve({
    entries: [root],
    quarantined: [
      quarantine(address("target", "shared")),
      quarantine(address("target", "private")),
    ],
    sources: [source("shared", ["private"]), source("private")],
  });

  expect(groupFor(result, "root")).toMatchObject({
    blockers: [{ _tag: "required-quarantined", dependency: dependency("target", "private") }],
  });
});

it.each([
  ["shared", "shared", true],
  ["private", "shared", true],
  ["private", "private", true],
  ["shared", "private", false],
] as const)("applies source declarations from %s to %s", (requesterOwner, targetOwner, allowed) => {
  const root = entry("root", {
    dependencies: [dependency("target", targetOwner)],
    owner: requesterOwner,
  });
  const target = entry("target", { activation: "opt-in", owner: targetOwner });

  const sources = [
    source("shared"),
    source("private", requesterOwner === "private" && targetOwner === "shared" ? ["shared"] : []),
  ];
  const result = resolve({ entries: [target, root], sources });

  if (allowed) {
    expect(selectedNames(result)).toContain(`${targetOwner}/target`);
  } else {
    expect(groupFor(result, "root")).toMatchObject({
      _tag: "blocked",
      blockers: [{ _tag: "required-source-undeclared" }],
    });
  }
});

it("blocks missing required agents", () => {
  const agent = { kind: "agent", name: "review", source: "shared" } as const;
  const required = entry("root", { dependencies: [agent] });
  const independent = entry("independent");
  const blocked = resolve({ entries: [required, independent] });
  expect(groupFor(blocked, "root")).toMatchObject({
    _tag: "blocked",
    blockers: [{ _tag: "required-missing", dependency: agent }],
  });
  expect(selectedNames(blocked)).toEqual(["shared/independent"]);
});

it("treats required self and multi-node cycles as co-installation groups", () => {
  const self = entry("self", { dependencies: [dependency("self")] });
  const alpha = entry("alpha", { dependencies: [dependency("beta")] });
  const beta = entry("beta", {
    activation: "opt-in",
    dependencies: [dependency("alpha")],
  });

  const result = resolve({ entries: [beta, self, alpha] });

  expect(groupFor(result, "self")).toMatchObject({ _tag: "selected", members: [address("self")] });
  expect(groupFor(result, "alpha")).toMatchObject({
    _tag: "selected",
    members: [address("alpha"), address("beta")],
  });
});

it("blocks a whole required cycle when an external requirement fails", () => {
  const alpha = entry("alpha", { dependencies: [dependency("beta")] });
  const beta = entry("beta", {
    activation: "opt-in",
    dependencies: [dependency("alpha"), dependency("missing")],
  });

  const result = resolve({ entries: [alpha, beta] });

  expect(groupFor(result, "alpha")).toMatchObject({
    _tag: "blocked",
    blockers: [{ _tag: "required-missing", requester: address("beta") }],
    members: [address("alpha"), address("beta")],
  });
  expect(selectedNames(result)).toEqual([]);
});

it("propagates blockers backward and prunes healthy branches of blocked requesters", () => {
  const alpha = entry("alpha", {
    dependencies: [dependency("broken"), dependency("healthy")],
  });
  const broken = entry("broken", {
    activation: "opt-in",
    dependencies: [dependency("missing")],
  });
  const healthy = entry("healthy", { activation: "opt-in" });

  const result = resolve({ entries: [healthy, broken, alpha] });

  expect(groupFor(result, "alpha")).toMatchObject({
    _tag: "blocked",
    blockers: [{ _tag: "required-missing", requester: address("broken") }],
  });
  expect(groupFor(result, "broken")).toMatchObject({ _tag: "blocked" });
  expect(groupFor(result, "healthy")).toBeUndefined();
});

it("retains a shared dependency reached by an independent healthy requester", () => {
  const broken = entry("broken", {
    dependencies: [dependency("missing"), dependency("shared-dependency")],
  });
  const healthy = entry("healthy", { dependencies: [dependency("shared-dependency")] });
  const sharedDependency = entry("shared-dependency", { activation: "opt-in" });

  const result = resolve({ entries: [sharedDependency, broken, healthy] });

  expect(groupFor(result, "broken")?._tag).toBe("blocked");
  expect(selectedNames(result)).toEqual(["shared/healthy", "shared/shared-dependency"]);
});

it("retains a healthy dependency that is independently selected despite a blocked requester", () => {
  const broken = entry("broken", {
    dependencies: [dependency("missing"), dependency("independent")],
  });
  const independent = entry("independent");

  const result = resolve({ entries: [independent, broken] });

  expect(groupFor(result, "broken")?._tag).toBe("blocked");
  expect(selectedNames(result)).toEqual(["shared/independent"]);
});

it.each([
  ["requested-missing", []],
  ["requested-quarantined", [quarantine(address("unresolved"))]],
] as const)("surfaces an unresolved explicit include as %s", (code, quarantined) => {
  const unresolved = address("unresolved");

  const result = resolve({
    choices: [choice(unresolved, "include")],
    entries: [],
    quarantined,
  });

  expect(result.requestBlockers).toEqual([{ _tag: code, address: unresolved }]);
});

it("normalizes input permutations and round-trips its JSON-safe schema", () => {
  const root = entry("root", {
    dependencies: [dependency("required"), dependency("second")],
  });
  const required = entry("required", { activation: "opt-in" });
  const second = entry("second", { activation: "opt-in" });
  const input = [root, required, second];
  const forward = resolve({ entries: input });
  const reversed = resolve({ entries: [...input].reverse() });

  expect(reversed).toEqual(forward);
  expect(
    Schema.decodeUnknownSync(DependencyResolutionSchema)(JSON.parse(JSON.stringify(forward))),
  ).toEqual(forward);
  expect(selectedDependencyAddresses(forward)).toEqual(
    forward.groups.flatMap((group) => (group._tag === "selected" ? group.members : [])),
  );
});

const thirdId = "00000000-0000-4000-8000-000000000003";
const fourthId = "00000000-0000-4000-8000-000000000004";

const entryIn = (
  name: string,
  registrationId: string,
  dependencies: SkillCatalogEntry["dependencies"] = [],
  activation: SkillCatalogEntry["activation"] = "opt-in",
) =>
  ({
    activation,
    userActivation: activation,
    address: { kind: "skill", name, sourceRegistrationId: registrationId },
    dependencies,
    description: `${name} description`,
    directoryPath: `/sources/${registrationId}/${name}`,
    frontmatter: { description: `${name} description`, name },
    projects: [],
    skillFilePath: `/sources/${registrationId}/${name}/SKILL.md`,
    sourcePath: `/sources/${registrationId}`,
    sourceRegistrationId: registrationId,
  }) satisfies SkillCatalogEntry;

const sourceAt = (
  registrationId: string,
  label: string,
  options: {
    readonly dependsOn?: ReadonlyArray<string>;
    readonly bundle?: { readonly identity: string; readonly bindings: Record<string, string> };
    readonly origin?: "builtin" | "bundle";
  } = {},
): NonNullable<Catalog["sources"]>[number] => ({
  registration: {
    id: registrationId,
    canonicalPath: `/sources/${registrationId}`,
    ...(options.bundle === undefined
      ? {}
      : {
          bundle: {
            identity: options.bundle.identity,
            sourceKey: label,
            bindings: options.bundle.bindings,
            sourceKeys: {},
            files: [],
          },
        }),
  },
  status: "healthy",
  label,
  labelOrigin: "declared",
  dependsOn: options.dependsOn ?? [],
  ...(options.origin === undefined ? {} : { origin: options.origin }),
});

const sharedId = address("x").sourceRegistrationId;
const privateId = address("x", "private").sourceRegistrationId;
const bundleIdentity = "a".repeat(64);

it.each([
  ["its own label", "shared", {}],
  ["a bundle binding that points back at itself", "alias", { bindings: { alias: sharedId } }],
] as const)(
  "resolves a dependency that names %s as its source to the requester's own source",
  (_case, sourceName, bundle) => {
    const root = entryIn(
      "root",
      sharedId,
      [{ kind: "skill", name: "target", source: sourceName }],
      "default",
    );
    const target = entryIn("target", sharedId);
    const sources = [
      sourceAt(
        sharedId,
        "shared",
        "bindings" in bundle
          ? { bundle: { identity: bundleIdentity, bindings: bundle.bindings } }
          : {},
      ),
    ];

    const result = resolve({ entries: [target, root], sources });

    expect(groupFor(result, "root")).toMatchObject({ _tag: "selected" });
    expect(selectedDependencyAddresses(result)).toEqual([root.address, target.address]);
  },
);

it.each([
  ["its own source", "shared", thirdId, ["helpers"]],
  ["a declared source", "helpers", sharedId, ["helpers"]],
  ["its own source while a declared label is absent", "shared", thirdId, ["helpers", "absent"]],
] as const)(
  "reports a dependency pinned to %s as missing when only another source provides it",
  (_case, sourceName, providerId, dependsOn) => {
    const root = entryIn(
      "root",
      sharedId,
      [{ kind: "skill", name: "target", source: sourceName }],
      "default",
    );

    const result = resolve({
      entries: [root, entryIn("target", providerId)],
      sources: [sourceAt(sharedId, "shared", { dependsOn }), sourceAt(thirdId, "helpers")],
    });

    expect(groupFor(result, "root")).toMatchObject({
      _tag: "blocked",
      blockers: [{ _tag: "required-missing", requester: root.address }],
    });
  },
);

it("lists every edge that names no single resource, with its position", () => {
  const root = entryIn(
    "root",
    sharedId,
    [
      { kind: "skill", name: "target", source: "shared" },
      { kind: "skill", name: "absent", source: "shared" },
      { kind: "skill", name: "target", source: "elsewhere" },
      { kind: "skill", name: "broken", source: "shared" },
      { kind: "skill", name: "twin", source: "left" },
    ],
    "default",
  );

  const edges = unresolvedDependencyEdges({
    entries: [
      root,
      entryIn("target", sharedId),
      entryIn("twin", thirdId),
      entryIn("twin", fourthId),
    ],
    quarantined: [quarantine(address("broken"))],
    sources: [
      sourceAt(sharedId, "shared", { dependsOn: ["left"] }),
      sourceAt(thirdId, "left"),
      sourceAt(fourthId, "left"),
    ],
  });

  expect(
    edges.map(({ requester, position, failure }) => [
      requester.address.name,
      position,
      failure.reason,
    ]),
  ).toEqual([
    ["root", 1, "missing"],
    ["root", 2, "source-undeclared"],
    ["root", 3, "quarantined"],
    ["root", 4, "ambiguous"],
  ]);
});

it("names the declared label no source carries, and refuses a source the requester never declared", () => {
  const edges = unresolvedDependencyEdges({
    entries: [
      entryIn("root", sharedId, [{ kind: "skill", name: "target", source: "ghost" }], "default"),
      entryIn(
        "lone",
        privateId,
        [{ kind: "skill", name: "audit", source: "elsewhere" }],
        "default",
      ),
      entryIn("audit", thirdId),
    ],
    quarantined: [],
    sources: [
      sourceAt(sharedId, "shared", { dependsOn: ["ghost", "phantom"] }),
      sourceAt(privateId, "private"),
      sourceAt(thirdId, "elsewhere"),
    ],
  });

  expect(edges.map(({ failure }) => failure)).toEqual([
    { reason: "source-unregistered", labels: ["ghost"] },
    { reason: "source-undeclared" },
  ]);
});

it.each([
  ["no source carries the label, and its own source holds the name", [], { ownMatch: true }],
  ["another source carries the label", [sourceAt(thirdId, "old")], {}],
] as const)("refuses an undeclared label, naming a rename when %s", (_case, others, rename) => {
  const edges = unresolvedDependencyEdges({
    entries: [
      entryIn("root", sharedId, [{ kind: "skill", name: "target", source: "old" }], "default"),
      entryIn("target", sharedId),
    ],
    quarantined: [],
    sources: [sourceAt(sharedId, "shared"), ...others],
  });

  expect(edges.map(({ failure }) => failure)).toEqual([{ reason: "source-undeclared", ...rename }]);
});

it("reports each edge to a label two sources carry as ambiguous", () => {
  const edges = unresolvedDependencyEdges({
    entries: [
      entryIn(
        "root",
        sharedId,
        [
          { kind: "skill", name: "target", source: "twin" },
          { kind: "skill", name: "other", source: "twin" },
        ],
        "default",
      ),
      entryIn("target", thirdId),
      entryIn("target", fourthId),
      entryIn("other", thirdId),
    ],
    quarantined: [],
    sources: [
      sourceAt(sharedId, "shared", { dependsOn: ["twin"] }),
      sourceAt(thirdId, "twin"),
      sourceAt(fourthId, "twin"),
    ],
  });

  expect(edges.map(({ failure }) => failure)).toEqual([
    { reason: "ambiguous" },
    { reason: "ambiguous" },
  ]);
});

it("names the source that quarantines a dependency and the labels an unreadable source may carry", () => {
  const edges = unresolvedDependencyEdges({
    entries: [
      entryIn("root", sharedId, [{ kind: "skill", name: "broken", source: "shared" }], "default"),
      entryIn("needy", thirdId, [{ kind: "skill", name: "x", source: "mystery" }], "default"),
    ],
    quarantined: [quarantine(address("broken"))],
    sources: [
      sourceAt(sharedId, "shared"),
      sourceAt(thirdId, "third", { dependsOn: ["mystery"] }),
      unhealthySourceAt(fourthId),
    ],
  });

  expect(edges.map(({ failure }) => failure)).toEqual([
    { reason: "quarantined", source: "shared" },
    {
      reason: "source-unhealthy",
      labels: ["mystery"],
      unhealthySources: [`/sources/${fourthId}`],
    },
  ]);
});

it("lists an unresolved edge of a catalog that reports no sources", () => {
  const edges = unresolvedDependencyEdges({
    entries: [entry("root", { dependencies: [dependency("absent")] })],
    quarantined: [],
  });

  expect(edges.map(({ position, failure }) => [position, failure.reason])).toEqual([
    [0, "source-undeclared"],
  ]);
});

it("blocks a dependency on a declared source label that no registered source carries", () => {
  const root = entryIn(
    "root",
    sharedId,
    [{ kind: "skill", name: "target", source: "absent" }],
    "default",
  );

  const result = resolve({
    entries: [root],
    sources: [sourceAt(sharedId, "shared", { dependsOn: ["absent"] })],
  });

  expect(groupFor(result, "root")).toMatchObject({
    _tag: "blocked",
    blockers: [{ _tag: "required-source-unregistered", requester: root.address }],
  });
});

it("blocks a dependency on a declared source label that two registered sources carry", () => {
  const root = entryIn(
    "root",
    sharedId,
    [{ kind: "skill", name: "target", source: "twin" }],
    "default",
  );
  const first = entryIn("target", thirdId);
  const second = entryIn("target", fourthId);

  const result = resolve({
    entries: [root, first, second],
    sources: [
      sourceAt(sharedId, "shared", { dependsOn: ["twin"] }),
      sourceAt(thirdId, "twin"),
      sourceAt(fourthId, "twin"),
    ],
  });

  expect(groupFor(result, "root")).toMatchObject({
    _tag: "blocked",
    blockers: [{ _tag: "required-ambiguous", requester: root.address }],
  });
});

/** A registered source whose declaration Tack cannot read, so its label is unknown. */
const unhealthySourceAt = (registrationId: string): NonNullable<Catalog["sources"]>[number] => ({
  issue: { code: "declaration-schema-invalid", message: "invalid" },
  registration: { id: registrationId, canonicalPath: `/sources/${registrationId}` },
  status: "unhealthy",
});

it("reports a dependency as from an unhealthy source when a registered source cannot be read", () => {
  const root = entryIn(
    "root",
    sharedId,
    [{ kind: "skill", name: "target", source: "helpers" }],
    "default",
  );

  const result = resolve({
    entries: [root],
    sources: [
      sourceAt(sharedId, "shared", { dependsOn: ["helpers"] }),
      unhealthySourceAt(fourthId),
      unhealthySourceAt(thirdId),
    ],
  });

  expect(groupFor(result, "root")).toMatchObject({
    _tag: "blocked",
    blockers: [
      {
        _tag: "required-source-unhealthy",
        requester: root.address,
        unhealthySources: [`/sources/${thirdId}`, `/sources/${fourthId}`],
      },
    ],
  });
});

it("resolves a bundled source's declared label through its bundle bindings", () => {
  const otherBundle = "b".repeat(64);
  const root = entryIn(
    "root",
    sharedId,
    [{ kind: "skill", name: "target", source: "helper" }],
    "default",
  );
  const bound = entryIn("target", thirdId);
  const foreign = entryIn("target", fourthId);

  const result = resolve({
    entries: [root, bound, foreign],
    sources: [
      sourceAt(sharedId, "shared", {
        dependsOn: ["helper"],
        bundle: { identity: bundleIdentity, bindings: { helper: thirdId } },
      }),
      sourceAt(thirdId, "helper", { bundle: { identity: bundleIdentity, bindings: {} } }),
      sourceAt(fourthId, "helper", { bundle: { identity: otherBundle, bindings: {} } }),
    ],
  });

  expect(selectedDependencyAddresses(result)).toEqual([root.address, bound.address]);
});

it("prefers a healthy built-in source over a registered source with the same label", () => {
  const root = entryIn(
    "root",
    sharedId,
    [{ kind: "skill", name: "target", source: "tack" }],
    "default",
  );
  const builtin = entryIn("target", thirdId);
  const registered = entryIn("target", fourthId);

  const result = resolve({
    entries: [root, builtin, registered],
    sources: [
      sourceAt(sharedId, "shared", { dependsOn: ["tack"] }),
      sourceAt(thirdId, "tack", { origin: "builtin" }),
      sourceAt(fourthId, "tack"),
    ],
  });

  expect(selectedDependencyAddresses(result)).toEqual([root.address, builtin.address]);
});

it("keeps one blocked group when two selected requesters share its failure", () => {
  const left = entry("left", { dependencies: [dependency("broken")] });
  const right = entry("right", { dependencies: [dependency("broken")] });
  const broken = entry("broken", { activation: "opt-in", dependencies: [dependency("missing")] });

  const result = resolve({ entries: [left, right, broken] });

  expect(result.groups.map((group) => [group._tag, group.members.map(({ name }) => name)])).toEqual(
    [
      ["blocked", ["broken"]],
      ["blocked", ["left"]],
      ["blocked", ["right"]],
    ],
  );
});

it("blocks a dependency naming a source its requester never declared", () => {
  const root = entryIn(
    "root",
    sharedId,
    [{ kind: "skill", name: "target", source: "elsewhere" }],
    "default",
  );

  const result = resolve({
    entries: [root, entryIn("target", thirdId)],
    sources: [sourceAt(sharedId, "shared"), sourceAt(thirdId, "elsewhere")],
  });

  expect(groupFor(result, "root")).toMatchObject({
    _tag: "blocked",
    blockers: [{ _tag: "required-source-undeclared", requester: root.address }],
  });
});

it("ignores quarantine diagnostics that carry no address", () => {
  const root = entry("root", { dependencies: [dependency("target")] });
  const { address: _address, ...addressless } = quarantine(address("target"));

  const result = resolve({ entries: [root], quarantined: [addressless] });

  expect(groupFor(result, "root")).toMatchObject({
    blockers: [{ _tag: "required-missing", requester: address("root") }],
  });
});

it("raises no request blocker for an unresolved exclude choice", () => {
  const result = resolve({ choices: [choice(address("gone"), "exclude")], entries: [] });

  expect(result.requestBlockers).toEqual([]);
  expect(resolutionIsUnresolved(result)).toBe(false);
});

it.each([
  ["a request blocker", { choices: [choice(address("gone"), "include")], entries: [] }, true],
  [
    "a blocked group",
    { entries: [entry("root", { dependencies: [dependency("missing")] })] },
    true,
  ],
  ["only selected groups", { entries: [entry("root")] }, false],
] as const)("reports a resolution with %s as unresolved: %s", (_case, input, unresolved) => {
  expect(resolutionIsUnresolved(resolve(input))).toBe(unresolved);
});
