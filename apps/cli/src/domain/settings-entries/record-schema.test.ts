import { expect, it } from "@effect/vitest";
import { Result, Schema } from "effect";
import { SettingsEntryRecordsSchema, SettingsEntryRecordSchema } from "./record-schema.ts";

const home = "/Users/ada";
const record = {
  settingsPath: `${home}/.claude/settings.json`,
  adapter: "claude",
  target: { _tag: "user", canonicalPath: home },
  resource: {
    kind: "hook",
    name: "review-batches",
    sourceRegistrationId: "00000000-0000-4000-8000-000000000001",
  },
  entries: [{ event: "Stop", group: { hooks: [{ type: "command", command: "say done" }] } }],
} as const;

const failure = (schema: Schema.Codec<unknown>, value: unknown) => {
  const result = Schema.decodeUnknownResult(schema)(value);
  return Result.isFailure(result) ? result.failure.message : undefined;
};

it("keeps a record of the settings file its adapter writes hooks into for its target", () => {
  expect(failure(SettingsEntryRecordSchema, record)).toBeUndefined();
  expect(
    failure(SettingsEntryRecordSchema, {
      ...record,
      target: { _tag: "project-root", projectName: "app", canonicalPath: "/work/app" },
      settingsPath: "/work/app/.claude/settings.local.json",
    }),
  ).toBeUndefined();
});

it.each([
  [
    "a settings file its adapter does not write",
    { settingsPath: `${home}/.claude/settings.local.json` },
  ],
  [
    "the team's committed project settings",
    {
      target: { _tag: "project-root", projectName: "app", canonicalPath: "/work/app" },
      settingsPath: "/work/app/.claude/settings.json",
    },
  ],
  ["an adapter that writes no hook", { adapter: "codex" }],
])("refuses a record of %s", (_label, overrides) => {
  expect(failure(SettingsEntryRecordSchema, { ...record, ...overrides })).toContain(
    "must be where its adapter writes hooks for its target",
  );
});

it("refuses a record without an entry", () => {
  expect(failure(SettingsEntryRecordSchema, { ...record, entries: [] })).toBeDefined();
});

it("keeps one record per settings file and hook", () => {
  expect(failure(SettingsEntryRecordsSchema, [record])).toBeUndefined();
  expect(failure(SettingsEntryRecordsSchema, [record, record])).toContain(
    "Settings entry records must be unique by settings file and hook.",
  );
});
