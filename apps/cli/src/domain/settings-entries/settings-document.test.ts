import { describe, expect, it } from "@effect/vitest";
import type { Schema } from "effect";
import {
  countHandler,
  editedHandlers,
  handlersOf,
  hookEntriesOf,
  placedHandlerText,
  readSettingsDocument,
  settingsText,
  withEntries,
  withoutHandlers,
  type HookEntry,
  type SettingsDocument,
} from "./settings-document.ts";
import { parseExactJson } from "../identity/exact-json.ts";

/** Whether the document holds every handler of the entry, in whatever group of its scope. */
const holdsEntry = (document: SettingsDocument, entry: HookEntry) =>
  handlersOf([entry]).every((placed) => countHandler(document, placed) > 0);

/** The document without the entries' handlers, as a removal of a hook takes them out. */
const withoutEntries = (document: SettingsDocument, entries: ReadonlyArray<HookEntry>) =>
  withoutHandlers(document, handlersOf(entries), []);

const review = { hooks: [{ type: "command", command: "tack docs review pending", timeout: 10 }] };
const lint = { matcher: "Edit", hooks: [{ type: "command", command: "lint" }] };
const theirs = { hooks: [{ type: "command", command: "say done" }] };

describe("hook entries", () => {
  it("lists every matcher group of every event, in the order the hook lists them", () => {
    const hooks = { UserPromptSubmit: [review], PostToolUse: [lint, review] } as const;
    expect(hookEntriesOf({ hooks, directoryPath: "/Users/ada/team/hooks" })).toEqual([
      { event: "UserPromptSubmit", group: review },
      { event: "PostToolUse", group: lint },
      { event: "PostToolUse", group: review },
    ]);
  });

  it("fills the folder of the hook's file in where a command names it", () => {
    const group = (command: string) => ({ hooks: [{ type: "command", command }] });
    const hooks = { Stop: [group("${TACK_HOOK_DIR}/check.sh")] } as const;
    expect(hookEntriesOf({ hooks, directoryPath: "/Users/ada/team/hooks" })).toEqual([
      { event: "Stop", group: group("/Users/ada/team/hooks/check.sh") },
    ]);
  });

  it("finds and counts entries by content, whatever the order of their keys", () => {
    const reordered = {
      hooks: [{ timeout: 10, command: "tack docs review pending", type: "command" }],
    };
    const document = { hooks: { Stop: [reordered, theirs, review] } };
    const [placed] = handlersOf([{ event: "Stop", group: review }]);
    expect(holdsEntry(document, { event: "Stop", group: review })).toBe(true);
    expect(placed === undefined ? 0 : countHandler(document, placed)).toBe(2);
    expect(holdsEntry(document, { event: "Stop", group: lint })).toBe(false);
    expect(holdsEntry(document, { event: "Notification", group: review })).toBe(false);
    expect(holdsEntry({}, { event: "Stop", group: review })).toBe(false);
  });

  it("passes over what is no group or no handler list, and an event the file does not hold", () => {
    const entry = { event: "Stop", group: review };
    const [placed] = handlersOf([entry]);
    const document = { hooks: { Stop: ["say", { hooks: "say" }, review] } };
    expect(placed === undefined ? 0 : countHandler(document, placed)).toBe(1);
    expect(withoutEntries(document, [entry])).toEqual({
      hooks: { Stop: ["say", { hooks: "say" }] },
    });
    expect(withoutEntries({ hooks: { PreToolUse: [lint] } }, [entry])).toEqual({
      hooks: { PreToolUse: [lint] },
    });
    expect(handlersOf([{ event: "Stop", group: {} }])).toEqual([]);
  });

  it.each(["constructor", "toString", "hasOwnProperty", "__proto__"])(
    "writes, finds and removes a handler under the event %s, which every object inherits",
    (event) => {
      const entry = { event, group: review };
      const document = { hooks: { Stop: [theirs] } };
      expect(holdsEntry(document, entry)).toBe(false);
      expect(withoutEntries(document, [entry])).toEqual(document);
      const written = withEntries(document, [entry]);
      expect(Object.entries(written.hooks ?? {})).toEqual([
        ["Stop", [theirs]],
        [event, [review]],
      ]);
      expect(holdsEntry(written, entry)).toBe(true);
      expect(withoutEntries(written, [entry])).toEqual(document);
    },
  );

  it("finds a group's handlers in whatever group of the same matcher holds them now", () => {
    const pair = {
      matcher: "Edit",
      hooks: [
        { type: "command", command: "lint" },
        { type: "command", command: "format" },
      ],
    };
    const entry = { event: "PostToolUse", group: pair };
    // Merged into someone's group of the same matcher, or split into one group per handler.
    const merged = {
      hooks: {
        PostToolUse: [
          { matcher: "Edit", hooks: [{ type: "command", command: "say" }, ...pair.hooks] },
        ],
      },
    };
    const split = {
      hooks: {
        PostToolUse: pair.hooks.map((handler) => ({ hooks: [handler], matcher: "Edit" })),
      },
    };
    expect(holdsEntry(merged, entry)).toBe(true);
    expect(holdsEntry(split, entry)).toBe(true);
    // Under another matcher, or with a handler changed, the group is not Tack's any more.
    expect(holdsEntry({ hooks: { PostToolUse: [{ ...pair, matcher: "Write" }] } }, entry)).toBe(
      false,
    );
    expect(
      holdsEntry({ hooks: { PostToolUse: [{ ...pair, hooks: pair.hooks.slice(0, 1) }] } }, entry),
    ).toBe(false);
    // Removing takes out only Tack's handlers, and a group left without one.
    expect(withoutEntries(merged, [entry])).toEqual({
      hooks: { PostToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "say" }] }] },
    });
    expect(withoutEntries(split, [entry])).toEqual({});
  });

  // Claude Code runs a group with no matcher, an empty one or `*` on every occurrence of its event.
  it.each([
    ["no matcher", {}, { matcher: "" }],
    ["no matcher", {}, { matcher: "*" }],
    ["an empty matcher", { matcher: "" }, {}],
    ["a matcher of *", { matcher: "*" }, { matcher: "" }],
  ])(
    "finds and removes a handler written with %s in a group whose matcher matches all the same",
    (_label, written, found) => {
      const handler = { type: "command", command: "lint" };
      const entry = { event: "Stop", group: { ...written, hooks: [handler] } };
      const document = { hooks: { Stop: [{ ...found, hooks: [handler] }] } };
      expect(holdsEntry(document, entry)).toBe(true);
      expect(withoutEntries(document, [entry])).toEqual({});
      // A matcher that names something is a scope of its own.
      expect(holdsEntry({ hooks: { Stop: [{ matcher: "Edit", hooks: [handler] }] } }, entry)).toBe(
        false,
      );
    },
  );

  it.each([
    [
      { type: "command", command: "lab-fmt --changed" },
      { matcher: "Edit|Write" },
      "`lab-fmt --changed` under Stop `Edit|Write`",
    ],
    [{ type: "prompt", prompt: "Is it done?" }, {}, "`Is it done?` under Stop"],
    [{ type: "agent", prompt: "Review it" }, { matcher: "*" }, "`Review it` under Stop"],
    [
      { type: "http", url: "https://example.com/hook" },
      { matcher: "" },
      "`https://example.com/hook` under Stop",
    ],
    [{ type: "mcp_tool", server: "memory", tool: "save" }, {}, "`memory/save` under Stop"],
    ["say done", { matcher: ["Edit"] }, '`"say done"` under Stop `["Edit"]`'],
    [{ type: "command" }, {}, "`undefined` under Stop"],
    [parseExactJson('{"type":"command","command":1e400}'), {}, "`1e400` under Stop"],
    [parseExactJson('{"type":1e400}'), {}, '`{"type":1e400}` under Stop'],
  ])(
    "names the handler %j by what it runs, and its matcher when it has one",
    (handler, scope, text) => {
      expect(placedHandlerText({ event: "Stop", scope, handler })).toBe(text);
    },
  );
});

// The planner's tests hold the rules of an edited handler; these hold the cases it never meets.
describe("the edited copies of recorded handlers", () => {
  const command = (text: string, timeout?: number) => ({
    type: "command",
    command: text,
    ...(timeout === undefined ? {} : { timeout }),
  });
  const placedUnder = (handler: Schema.Json) => ({ event: "Stop", scope: {}, handler });

  it("takes only a handler that runs the same thing for an edited copy, and writes beside another", () => {
    // `lint` had its timeout edited: it is `lint`'s copy. `fmt --all` runs another command, so it may be
    // the user's own, and Tack writes `fmt` beside it.
    const entry = { event: "Stop", group: { hooks: [command("fmt", 10), command("lint", 30)] } };
    const document = {
      hooks: { Stop: [{ hooks: [command("fmt --all", 10), command("lint", 60)] }] },
    };
    expect(editedHandlers(document, [entry], [], [])).toEqual({
      missing: handlersOf([entry]),
      replaces: [placedUnder(command("lint", 60))],
      ambiguous: [],
      beside: [placedUnder(command("fmt --all", 10))],
    });
  });

  it("finds no edited copy of a value that is no handler, and takes no such value as one", () => {
    const entry = { event: "Stop", group: { hooks: ["say", command("lint")] } };
    const document = { hooks: { Stop: ["shout", { hooks: ["shout", { type: "unknown" }] }] } };
    expect(editedHandlers(document, [entry], [], [])).toEqual({
      missing: handlersOf([entry]),
      replaces: [],
      ambiguous: [],
      beside: [],
    });
  });
});

describe("settings documents", () => {
  it.each([
    ["a list", [], "not-an-object"],
    ["a string", "settings", "not-an-object"],
    ["hooks that are a list", { hooks: [] }, "hooks-not-an-object"],
    ["an event that is no list", { hooks: { Stop: {} } }, "event-not-a-list"],
    ["a number", parseExactJson("9007199254740993"), "not-an-object"],
    [
      "hooks that are a number",
      parseExactJson('{"hooks":9007199254740993}'),
      "hooks-not-an-object",
    ],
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

  it("keeps the operator's own empty hooks and event lists, and drops only what it empties", () => {
    const entry = { event: "PreToolUse", group: lint };
    expect(
      withoutEntries({ model: "opus", hooks: { Stop: [], PreToolUse: [lint] } }, [entry]),
    ).toEqual({ model: "opus", hooks: { Stop: [] } });
    expect(withEntries({ hooks: { Stop: [] } }, [entry])).toEqual({
      hooks: { Stop: [], PreToolUse: [lint] },
    });
    expect(withoutEntries({ hooks: {} }, [entry])).toEqual({ hooks: {} });
    expect(withEntries({ hooks: {} }, [])).toEqual({ hooks: {} });
    expect(withEntries({ model: "opus" }, [])).toEqual({ model: "opus" });
  });

  it("keeps every number as it is written, and takes out no handler with another number", () => {
    const entry = { event: "Stop", group: { hooks: [{ type: "command", command: "lint" }] } };
    const text = `{
  "id": 9007199254740993,
  "hooks": {
    "Stop": [
      9007199254740993,
      {
        "matcher": 0.1234567890123456789,
        "hooks": [
          {
            "type": "command",
            "command": "lint",
            "timeout": 12345678901234567890
          }
        ]
      }
    ]
  },
  "ratio": 1e400
}
`;
    const read = readSettingsDocument(parseExactJson(text));
    const document = "document" in read ? read.document : {};
    const added = withEntries(document, [entry]);
    expect(settingsText(added, text)).not.toBe(text);
    expect(settingsText(withoutEntries(added, [entry]), text)).toBe(text);
    // JavaScript rounds both timeouts to one number, so only their text tells them apart.
    const timed = (timeout: string) =>
      parseExactJson(`{"type":"command","command":"lint","timeout":${timeout}}`);
    const scope = { matcher: parseExactJson("0.1234567890123456789") };
    const placed = (timeout: string) => ({ event: "Stop", scope, handler: timed(timeout) });
    expect(countHandler(document, placed("12345678901234567890"))).toBe(1);
    expect(countHandler(document, placed("12345678901234567891"))).toBe(0);
    expect(placedHandlerText(placed("1"))).toBe("`lint` under Stop `0.1234567890123456789`");
  });

  it("writes a document with the indentation of the text it was read from, and a final newline", () => {
    expect(settingsText({ a: 1 }, undefined)).toBe('{\n  "a": 1\n}\n');
    expect(settingsText({ a: 1 }, '{\n    "b": 2\n}')).toBe('{\n    "a": 1\n}\n');
    expect(settingsText({ a: 1 }, '{\n\t"b": 2\n}')).toBe('{\n\t"a": 1\n}\n');
    expect(settingsText({ a: 1 }, "{}")).toBe('{\n  "a": 1\n}\n');
  });
});
