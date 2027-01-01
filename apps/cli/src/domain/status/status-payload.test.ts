import { expect, it } from "@effect/vitest";
import { Schema } from "effect";
import { readFileSync } from "node:fs";
import { StatusPayloadSchema, StatusReportSchema, statusPayload } from "./status-schema.ts";

/** Complete status reports, as `doctor` reads them, from before the payload was trimmed. */
const fixture = (name: string) =>
  Schema.decodeUnknownSync(StatusReportSchema)(
    JSON.parse(
      readFileSync(
        new URL(`../../../test/fixtures/status-report-${name}.json`, import.meta.url),
        "utf8",
      ),
    ),
  );

it("publishes a payload that decodes with its own schema", () => {
  for (const name of ["before", "trouble", "after"]) {
    const payload = statusPayload(fixture(name));
    expect(
      Schema.decodeUnknownSync(StatusPayloadSchema, { onExcessProperty: "error" })(payload),
    ).toEqual(payload);
  }
});

it("counts the catalog instead of copying it, each kind of taken name apart from the quarantined", () => {
  const trouble = fixture("trouble");
  // A taken name is reported as an issue of that resource, with its holder, as catalog does: a
  // skill Tack generates, or a resource of another source.
  const [first] = trouble.catalog.issues.flatMap(({ subject }) =>
    subject._tag === "resource" ? [subject] : [],
  );
  if (first === undefined) throw new Error("The fixture has no resource issue.");
  const other = {
    kind: "skill" as const,
    name: "lint",
    source: "team",
    sourcePath: "/Users/ada/src/team",
    sourceRegistrationId: first.sourceRegistrationId,
    path: "/Users/ada/src/team/skills/lint",
  };
  const taken = [
    { _tag: "generated" as const, generatedFor: "the guidance of the source tack" },
    { _tag: "resource" as const, resource: other },
    { _tag: "resource" as const, resource: other },
  ].map((holder) => ({
    code: "resource-name-taken",
    message: "Taken.",
    subject: { ...first, holder },
  }));
  const report = {
    ...trouble,
    catalog: { ...trouble.catalog, issues: [...trouble.catalog.issues, ...taken] },
  };
  const payload = statusPayload(report);
  expect(payload.catalog).toEqual({
    quarantined: trouble.catalog.issues.filter(({ subject }) => subject._tag === "resource").length,
    takenGeneratedNames: 1,
    nameClashes: 2,
    resources: report.catalog.resources.length,
    unavailable: report.catalog.issues.filter(({ subject }) => subject._tag !== "resource").length,
  });
});

it("names each destination's resource once and drops the repeated evidence", () => {
  const report = fixture("trouble");
  const payload = statusPayload(report);
  expect(payload.destinations).toHaveLength(report.destinations.length);
  for (const [index, destination] of payload.destinations.entries()) {
    const source = report.destinations[index];
    expect(destination._tag).toBe(source?._tag);
    expect(destination.destinationPath).toBe(source?.destinationPath);
    expect(destination.address).toEqual((source?.desired[0] ?? source?.evidence)?.address);
    expect("desired" in destination).toBe(false);
    expect("evidence" in destination).toBe(false);
    // A matching link is exactly what was expected: observing it adds nothing.
    expect("observed" in destination).toBe(destination._tag !== "matching");
  }
});

it("says who keeps a recorded link of a disabled adapter, and whether it is as Tack made it", () => {
  const trouble = fixture("trouble");
  const target = { _tag: "project-root", canonicalPath: "/fx/app", projectName: "app" } as const;
  const sourceRegistrationId = "0d5b3402-2162-4620-ae41-ddc81538eb23";
  const link = (adapter: "codex" | "cursor", name: string) => {
    const destinationPath = `/fx/app/.${adapter === "codex" ? "agents" : adapter}/skills/${name}`;
    const evidence = {
      adapter,
      address: { kind: "skill" as const, name, sourceRegistrationId },
      sourceDirectoryPath: `/fx/source/skills/${name}`,
      sourceRegistrationId,
      target,
    };
    return {
      _tag: "matching" as const,
      adapter,
      desired: [evidence],
      destinationPath,
      evidence,
      observation: {
        _tag: "relative-link" as const,
        canonicalTarget: evidence.sourceDirectoryPath,
        destinationPath,
        rawTarget: `../../../source/skills/${name}`,
      },
      target,
      targetHealth: "healthy" as const,
    };
  };
  const gone = link("codex", "c");
  const replaced = link("codex", "d");
  const owed = link("codex", "e");
  const { evidence: _, ...neverLinked } = link("codex", "f");
  const keptOf = (enabledAdapters: ReadonlyArray<"claude" | "codex" | "cursor">) =>
    statusPayload({
      ...trouble,
      enabledAdapters,
      destinations: [
        link("codex", "a"),
        // Deselected, and no sync has removed it yet: it needs work, and is as Tack made it.
        { ...link("codex", "b"), _tag: "drift" as const, desired: [] },
        {
          ...gone,
          _tag: "expected-absent" as const,
          observation: { _tag: "absent" as const, destinationPath: gone.destinationPath },
        },
        {
          ...replaced,
          _tag: "drift" as const,
          observation: {
            _tag: "entry" as const,
            destinationPath: replaced.destinationPath,
            entryType: "directory" as const,
          },
        },
        {
          ...owed,
          pendingRemoval: {
            cause: "clean" as const,
            destinationPath: owed.destinationPath,
            evidence: owed.evidence,
          },
        },
        {
          ...neverLinked,
          _tag: "expected-absent" as const,
          observation: { _tag: "absent" as const, destinationPath: neverLinked.destinationPath },
        },
        link("cursor", "a"),
      ],
    }).destinations.map(({ kept }) => kept);
  // Cursor reads `.agents/skills`. A link that owes its removal goes, and a pick has no link yet.
  const by = ["cursor"];
  expect(keptOf(["cursor"])).toEqual([
    { by, state: "linked" },
    { by, state: "linked" },
    { by, state: "absent" },
    { by, state: "changed" },
    undefined,
    undefined,
    undefined,
  ]);
  for (const enabled of [["codex", "cursor"], ["claude"]] as const)
    expect(keptOf(enabled).every((kept) => kept === undefined)).toBe(true);
});

it("keeps what was observed at a destination that needs attention, without its path", () => {
  const drifted = statusPayload(fixture("trouble")).destinations.find(
    ({ _tag }) => _tag === "drift",
  );
  expect(drifted?.observed).toBeDefined();
  expect(JSON.stringify(drifted?.observed)).not.toContain(drifted?.destinationPath);
});

it("shrinks the parts that grow with the install: destinations and the catalog", () => {
  for (const name of ["before", "trouble", "after"]) {
    const report = fixture(name);
    const payload = statusPayload(report);
    expect(JSON.stringify(payload.destinations).length * 1.5).toBeLessThan(
      JSON.stringify(report.destinations).length,
    );
    expect(JSON.stringify(payload.catalog).length * 20).toBeLessThan(
      JSON.stringify(report.catalog).length,
    );
  }
});
