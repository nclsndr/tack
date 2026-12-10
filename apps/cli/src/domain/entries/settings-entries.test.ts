import { describe, expect, it } from "@effect/vitest";
import {
  countEntry,
  holdsEntry,
  hookEntriesOf,
  readSettingsDocument,
  settingsText,
  withEntries,
  withoutEntries,
} from "./settings-entries.ts";

const review = { hooks: [{ type: "command", command: "tack docs review pending", timeout: 10 }] };
const lint = { matcher: "Edit", hooks: [{ type: "command", command: "lint" }] };
const theirs = { hooks: [{ type: "command", command: "say done" }] };

describe("hook entries", () => {
  it("lists every matcher group of every event, in the order the hook lists them", () => {
    expect(hookEntriesOf({ UserPromptSubmit: [review], PostToolUse: [lint, review] })).toEqual([
      { event: "UserPromptSubmit", group: review },
      { event: "PostToolUse", group: lint },
      { event: "PostToolUse", group: review },
    ]);
  });

  it("finds and counts entries by content, whatever the order of their keys", () => {
    const reordered = {
      hooks: [{ timeout: 10, command: "tack docs review pending", type: "command" }],
    };
    const document = { hooks: { Stop: [reordered, theirs, review] } };
    expect(holdsEntry(document, { event: "Stop", group: review })).toBe(true);
    expect(countEntry(document, { event: "Stop", group: review })).toBe(2);
    expect(countEntry(document, { event: "Stop", group: lint })).toBe(0);
    expect(holdsEntry(document, { event: "Notification", group: review })).toBe(false);
    expect(holdsEntry({}, { event: "Stop", group: review })).toBe(false);
  });
});

describe("settings documents", () => {
  it.each([
    ["a list", [], "not-an-object"],
    ["a string", "settings", "not-an-object"],
    ["hooks that are a list", { hooks: [] }, "hooks-not-an-object"],
    ["an event that is no list", { hooks: { Stop: {} } }, "event-not-a-list"],
  ])("refuses %s, which the harness cannot read either", (_label, value, issue) => {
    expect(readSettingsDocument(value)).toEqual({ issue });
  });

  it.each([
    ["an empty object", {}],
    ["settings without hooks", { model: "opus" }],
    ["settings with hooks", { hooks: { Stop: [theirs] } }],
  ])("reads %s as a document", (_label, value) => {
    expect(readSettingsDocument(value)).toEqual({ document: value });
  });

  it("adds each entry as its own group at the end of its event, and keeps every other key", () => {
    const document = { model: "opus", hooks: { Stop: [theirs] }, env: { A: "1" } };
    expect(
      withEntries(document, [
        { event: "Stop", group: review },
        { event: "UserPromptSubmit", group: review },
      ]),
    ).toEqual({
      model: "opus",
      hooks: { Stop: [theirs, review], UserPromptSubmit: [review] },
      env: { A: "1" },
    });
    expect(Object.keys(withEntries(document, [{ event: "Stop", group: review }]))).toEqual([
      "model",
      "hooks",
      "env",
    ]);
  });

  it("removes only the first group equal to each entry, then the event and hooks it empties", () => {
    const document = {
      model: "opus",
      hooks: { Stop: [theirs, review, review], PreToolUse: [lint] },
    };
    expect(withoutEntries(document, [{ event: "Stop", group: review }])).toEqual({
      model: "opus",
      hooks: { Stop: [theirs, review], PreToolUse: [lint] },
    });
    expect(withoutEntries(document, [{ event: "PreToolUse", group: lint }])).toEqual({
      model: "opus",
      hooks: { Stop: [theirs, review, review] },
    });
    expect(
      withoutEntries({ model: "opus", hooks: { PreToolUse: [lint] } }, [
        { event: "PreToolUse", group: lint },
      ]),
    ).toEqual({ model: "opus" });
    expect(withoutEntries(document, [{ event: "Stop", group: lint }])).toEqual(document);
  });

  it("writes a document with the indentation of the text it was read from, and a final newline", () => {
    expect(settingsText({ a: 1 }, undefined)).toBe('{\n  "a": 1\n}\n');
    expect(settingsText({ a: 1 }, '{\n    "b": 2\n}')).toBe('{\n    "a": 1\n}\n');
    expect(settingsText({ a: 1 }, '{\n\t"b": 2\n}')).toBe('{\n\t"a": 1\n}\n');
    expect(settingsText({ a: 1 }, "{}")).toBe('{\n  "a": 1\n}\n');
  });
});
