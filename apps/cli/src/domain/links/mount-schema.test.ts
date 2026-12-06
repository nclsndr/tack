import { expect, it } from "@effect/vitest";
import { Schema } from "effect";
import {
  MountLinkSchema,
  OwedRemovalsSchema,
  isMountRemoval,
  mountLink,
  mountPendingRemovalsOf,
  managedMountsOf,
  ownerOf,
  reportMountLink,
  splitOwedRemovals,
  type MountLink,
} from "./mount-schema.ts";

const source = "21380456-fa78-4ed4-95ae-110da2a6d41c";

const mount = (name: string): MountLink => ({
  projectName: "demo",
  root: "/work/demo",
  resource: { kind: "docs", sourceRegistrationId: source, name },
  destinationPath: `/work/demo/.tack/docs/${name}`,
  sourceDirectoryPath: `/sources/docs/${name}`,
});

it("records a mount as a mount link owned by the owner of its kind", () => {
  expect(ownerOf(mount("guide"))).toBe("docs");
  expect(mountLink(mount("guide"))).toMatchObject({ delivery: { _tag: "mount" }, owner: "docs" });
  expect(reportMountLink(mount("guide"))).toMatchObject({ owner: "docs" });
});

it.each(["/work/demo", "/work/other/guide", "/work/demo/../guide"])(
  "refuses a mount whose destination %s is not inside its root",
  (destinationPath) => {
    expect(() =>
      Schema.decodeUnknownSync(MountLinkSchema)({ ...mount("guide"), destinationPath }),
    ).toThrow();
  },
);

it("names the containment rule when a mount leaves its root", () => {
  expect(() =>
    Schema.decodeUnknownSync(MountLinkSchema)({
      ...mount("guide"),
      destinationPath: "/work/other/guide",
    }),
  ).toThrow("A mount must keep its destination inside its root.");
});

it("leaves pending-only records out of the managed mounts", () => {
  const managed = mountLink(mount("guide"));
  const pendingOnly = {
    ...mountLink(mount("notes")),
    removal: { cause: "clean" as const },
    pendingOnly: true as const,
  };

  expect(managedMountsOf([managed, pendingOnly])).toEqual([mount("guide")]);
});

it("reports owed mount removals in destination order with their owner and link text", () => {
  const owed = (name: string) => ({
    ...mountLink(mount(name)),
    removal: { cause: "reset" as const },
  });

  const removals = mountPendingRemovalsOf([
    owed("notes"),
    mountLink(mount("other")),
    owed("guide"),
  ]);

  expect(removals).toEqual([
    {
      cause: "reset",
      destinationPath: mount("guide").destinationPath,
      evidence: reportMountLink(mount("guide")),
    },
    {
      cause: "reset",
      destinationPath: mount("notes").destinationPath,
      evidence: reportMountLink(mount("notes")),
    },
  ]);
  expect(removals[0]?.evidence.relativeTarget).toBe("../../../../sources/docs/guide");
  expect(removals.every(isMountRemoval)).toBe(true);
  expect(splitOwedRemovals(removals)).toEqual({ harness: [], mounts: removals });
  expect(Schema.decodeUnknownSync(OwedRemovalsSchema)(removals)).toEqual(removals);
});

it.each([
  [
    "repeat a destination",
    ["guide", "guide"],
    "Pending removals must be unique by destination path.",
  ],
  [
    "are out of destination order",
    ["notes", "guide"],
    "Pending removals must use canonical code-unit ordering.",
  ],
])("refuses reported removals that %s", (_case, names, message) => {
  const removals = names.map((name) => ({
    cause: "clean",
    destinationPath: mount(name).destinationPath,
    evidence: reportMountLink(mount(name)),
  }));

  expect(() => Schema.decodeUnknownSync(OwedRemovalsSchema)(removals)).toThrow(message);
});
