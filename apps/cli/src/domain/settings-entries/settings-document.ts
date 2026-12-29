import { Schema } from "effect";
import {
  deepStrictEqual,
  isPlainObject,
  jsonRecordOf,
  type JsonRecord,
} from "../identity/portable.ts";
import { orList } from "../word-lists.ts";
import {
  HookGroupSchema,
  type HookCatalogEntry,
  type HookEvents,
} from "../sources/catalog-schema.ts";
import { withHookFolder } from "./hook-folder.ts";

/**
 * One entry Tack writes into a harness's settings file for a hook: one matcher group under one
 * event, exactly as the hook declares it but for its hook folder, which is filled in. Tack finds it
 * again by its whole content, so it adds no marker of its own to what the harness reads.
 */
const HookEntrySchema = Schema.Struct({
  event: Schema.String.check(Schema.isMinLength(1)),
  group: HookGroupSchema,
});
/** One matcher group under one event. */
export type HookEntry = typeof HookEntrySchema.Type;

/** The entries of one hook in one settings file: at least one, as every hook writes one. */
export const HookEntriesSchema = Schema.Array(HookEntrySchema).check(Schema.isMinLength(1));

/**
 * The entries a hook writes: every matcher group of every event, in the order the hook lists them,
 * with the folder that holds its file filled in where its commands name it.
 */
export const hookEntriesOf = ({
  hooks,
  directoryPath,
}: Pick<HookCatalogEntry, "hooks" | "directoryPath">): ReadonlyArray<HookEntry> =>
  Object.entries(hooks).flatMap(([event, groups]) =>
    groups.map((group) => ({ event, group: withHookFolder(group, directoryPath) })),
  );

/**
 * The keys Claude Code keeps in a matcher group and in each type of handler, from its published
 * settings schema (json.schemastore.org/claude-code-settings.json). It drops any other key there the
 * next time it writes the file, so a hook carrying one would no longer be as Tack wrote it.
 */
const groupKeys = new Set(["matcher", "hooks"]);
// A map, not an object: a handler's type such as `constructor` must not find an inherited member.
const handlerKeys: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  [
    "command",
    new Set([
      "type",
      "command",
      "timeout",
      "onFailure",
      "async",
      "asyncRewake",
      "shell",
      "if",
      "statusMessage",
      "args",
    ]),
  ],
  [
    "prompt",
    new Set(["type", "prompt", "model", "timeout", "if", "statusMessage", "continueOnBlock"]),
  ],
  ["agent", new Set(["type", "prompt", "model", "timeout", "if", "statusMessage"])],
  [
    "http",
    new Set([
      "type",
      "url",
      "headers",
      "allowedEnvVars",
      "timeout",
      "onFailure",
      "if",
      "statusMessage",
    ]),
  ],
  [
    "mcp_tool",
    new Set(["type", "server", "tool", "input", "timeout", "onFailure", "if", "statusMessage"]),
  ],
]);

/**
 * The first part of a hook's events a harness would not keep as written: a group without a list of
 * handlers, a handler of an unknown type, or a key Claude Code drops from a group or a handler. It
 * reads as the end of a sentence, or is undefined when every group keeps its shape.
 */
export const unkeptHookPart = (events: HookEvents): string | undefined =>
  Object.entries(events)
    .flatMap(([event, groups]) =>
      groups.flatMap((group, groupIndex) => {
        const where = `group ${groupIndex + 1} of ${event}`;
        const extra = Object.keys(group).find((key) => groupKeys.has(key) === false);
        if (extra !== undefined) return [`${where} has the key ${extra}, which Claude Code drops`];
        const { hooks } = group;
        if (Array.isArray(hooks) === false || hooks.length === 0)
          return [`${where} has no list of handlers under hooks`];
        return hooks.flatMap((handler, index) => {
          const at = `handler ${index + 1} of ${where}`;
          const keys = isPlainObject(handler)
            ? handlerKeys.get(String(handler["type"]))
            : undefined;
          if (keys === undefined || isPlainObject(handler) === false)
            return [`${at} is not one of the types ${orList(handlerKeys.keys())}`];
          const key = Object.keys(handler).find((each) => keys.has(each) === false);
          return key === undefined ? [] : [`${at} has the key ${key}, which Claude Code drops`];
        });
      }),
    )
    .at(0);

/**
 * Why Tack cannot use a settings file: it `cannot-read` it, or it is `not-json`, `not-an-object`,
 * or its `hooks` is `hooks-not-an-object` or holds an `event-not-a-list`. The CLI words each.
 */
export const SettingsIssueSchema = Schema.Literals([
  "cannot-read",
  "not-json",
  "not-an-object",
  "hooks-not-an-object",
  "event-not-a-list",
]);
/** Why Tack cannot use a settings file. */
export type SettingsIssue = typeof SettingsIssueSchema.Type;

/** The `hooks` of a settings document: each event with its list of matcher groups. */
type SettingsHooks = Readonly<Record<string, ReadonlyArray<Schema.Json>>>;

/** The matcher groups the hooks hold under an event, none when they do not name it. */
const groupsUnder = (hooks: SettingsHooks, event: string): ReadonlyArray<Schema.Json> =>
  // A map, not the object: an event such as `constructor` must not find an inherited member.
  new Map(Object.entries(hooks)).get(event) ?? [];

/**
 * A settings document: a JSON object whose keys belong to the harness, Tack's entries among them,
 * and whose `hooks`, when present, lists the matcher groups of each event.
 */
export type SettingsDocument = JsonRecord & { readonly hooks?: SettingsHooks };

/**
 * Reads a parsed settings file as a document that can take Tack's entries, or says why it cannot:
 * it must be a JSON object, and its `hooks`, when present, an object whose every value is a list.
 * Tack does not repair a file the harness itself cannot read.
 */
export const readSettingsDocument = (
  value: Schema.Json,
): { readonly document: SettingsDocument } | { readonly issue: SettingsIssue } => {
  const object = jsonRecordOf(value);
  if (object === undefined) return { issue: "not-an-object" };
  const { hooks } = object;
  if (hooks === undefined) return { document: object };
  if (isPlainObject(hooks) === false) return { issue: "hooks-not-an-object" };
  const events = Object.entries(hooks);
  const lists = events.flatMap(([event, groups]) =>
    Array.isArray(groups) ? [[event, groups] as const] : [],
  );
  return lists.length === events.length
    ? { document: { ...object, hooks: Object.fromEntries(lists) } }
    : { issue: "event-not-a-list" };
};

/**
 * One handler of an entry where the harness runs it: under its event, in a group whose other keys,
 * such as its matcher, are `scope`. Two placed handlers that are equal run the same program on the
 * same events, whichever group holds them, so Tack finds its entries again handler by handler: a
 * harness or a person that merges or splits groups changes nothing Tack owns.
 */
export const PlacedHandlerSchema = Schema.Struct({
  event: Schema.String,
  scope: Schema.JsonObject,
  handler: Schema.Json,
});
/** One handler under its event, with its group's other keys. */
export type PlacedHandler = typeof PlacedHandlerSchema.Type;

/**
 * A group's scope as Claude Code reads it. A missing matcher, `""` and `"*"` each match every
 * occurrence of the event, as https://code.claude.com/docs/en/hooks says under "Matcher patterns",
 * so a group that has any of them has the same scope as one that has none.
 */
const effectiveScope = (scope: Readonly<Record<string, unknown>>) => {
  const { matcher, ...rest } = scope;
  return matcher === undefined || matcher === "" || matcher === "*" ? rest : scope;
};

/** Whether two groups' scopes run their handlers on the same occurrences of an event. */
const sameScope = (
  left: Readonly<Record<string, unknown>>,
  right: Readonly<Record<string, unknown>>,
) => deepStrictEqual(effectiveScope(left), effectiveScope(right));

/** A matcher group's keys other than `hooks`, and its handlers. */
const splitGroup = (group: JsonRecord) => {
  const { hooks, ...scope } = group;
  return { scope, handlers: Array.isArray(hooks) ? hooks : [] };
};

/** A value of an event's list split as a matcher group, or nothing for a value no group is. */
const groupParts = (value: Schema.Json) => {
  const group = jsonRecordOf(value);
  return group === undefined ? undefined : { group, ...splitGroup(group) };
};

/** The handlers of entries, each with its event and its group's other keys. */
export const handlersOf = (entries: ReadonlyArray<HookEntry>): ReadonlyArray<PlacedHandler> =>
  entries.flatMap(({ event, group }) => {
    const { scope, handlers } = splitGroup(group);
    return handlers.map((handler) => ({ event, scope, handler }));
  });

/** Every handler the document holds under an event, each with its group's other keys. */
const handlersUnder = (document: SettingsDocument, event: string): ReadonlyArray<PlacedHandler> =>
  groupsUnder(document.hooks ?? {}, event).flatMap((group) => {
    const parts = groupParts(group);
    return parts === undefined
      ? []
      : parts.handlers.map((handler) => ({ event, scope: parts.scope, handler }));
  });

/**
 * Each group of the handler's event whose other keys are its scope and that holds it: where the
 * group is, its parts, the index of the handler's first copy in it, and how many copies it holds.
 */
const holdersOf = (hooks: SettingsHooks, placed: PlacedHandler) =>
  groupsUnder(hooks, placed.event).flatMap((group, at) => {
    const parts = groupParts(group);
    if (parts === undefined || sameScope(parts.scope, placed.scope) === false) return [];
    const copies = parts.handlers.flatMap((handler, index) =>
      deepStrictEqual(handler, placed.handler) ? [index] : [],
    );
    const [first] = copies;
    return first === undefined ? [] : [{ at, parts, first, count: copies.length }];
  });

/** Whether two placed handlers are the same handler in the same place. */
const samePlacedHandler = (left: PlacedHandler, right: PlacedHandler) =>
  left.event === right.event &&
  sameScope(left.scope, right.scope) &&
  deepStrictEqual(left.handler, right.handler);

/** How many times the document holds the handler: under its event, in a group of the same scope. */
export const countHandler = (document: SettingsDocument, placed: PlacedHandler) =>
  holdersOf(document.hooks ?? {}, placed).reduce((total, { count }) => total + count, 0);

/**
 * Whether the document holds the handler beyond the copies `claimed` accounts for, one copy for each
 * equal handler there. Equal handlers carry no mark of whose they are, so only their count tells
 * whether a copy is left that nobody else claims.
 */
export const holdsBeyond = (
  document: SettingsDocument,
  claimed: ReadonlyArray<PlacedHandler>,
  placed: PlacedHandler,
) =>
  countHandler(document, placed) > claimed.filter((each) => samePlacedHandler(each, placed)).length;

/**
 * The fields that say what a handler of each type runs: its command, its prompt, its URL, or its
 * MCP server and tool. Two handlers of one type with the same values run the same thing, however
 * their other fields, such as a timeout, differ.
 */
const runFields: ReadonlyMap<string, ReadonlyArray<string>> = new Map([
  ["command", ["command"]],
  ["prompt", ["prompt"]],
  ["agent", ["prompt"]],
  ["http", ["url"]],
  ["mcp_tool", ["server", "tool"]],
]);

/** A handler's type and what it runs, or undefined for a value that is no handler of a known type. */
const runOf = (handler: unknown) => {
  if (isPlainObject(handler) === false) return undefined;
  const { type } = handler;
  const fields = typeof type === "string" ? runFields.get(type) : undefined;
  return fields === undefined ? undefined : { type, values: fields.map((field) => handler[field]) };
};

/** A value of a settings file in a sentence: a string as it is, anything else as its JSON. */
const valueText = (value: unknown) =>
  typeof value === "string" ? value : (JSON.stringify(value) ?? String(value));

/**
 * How a placed handler reads in a sentence: what it runs, then its event and its matcher when it
 * has one, such as `` `lab-fmt --changed` under PostToolUse `Edit|Write` ``. A matcher that matches
 * everything reads as none.
 */
export const placedHandlerText = (placed: PlacedHandler) => {
  const run = runOf(placed.handler);
  const matcher = effectiveScope(placed.scope)["matcher"];
  return `\`${run === undefined ? JSON.stringify(placed.handler) : run.values.map(valueText).join("/")}\` under ${placed.event}${matcher === undefined ? "" : ` \`${valueText(matcher)}\``}`;
};

/**
 * What became of the handlers of recorded entries that the document no longer holds as recorded:
 *
 * - `missing`: each recorded handler the document does not hold under its event and scope, beyond the
 *   copies that the `claimed` handlers of other hooks account for.
 * - `replaces`: the edited copy of a missing handler, which none of Tack's `owned` handlers is: the
 *   one handler of its event that runs the same thing as the recorded one, its timeout, matcher or
 *   another field edited. A handler that runs something else may be one Tack never wrote, however
 *   much else it shares with Tack's, so it is never taken for Tack's.
 * - `ambiguous`: each missing handler for which the document holds several such handlers, so Tack
 *   cannot tell which one was its own.
 * - `beside`: when no handler of its event runs what a missing handler ran, the handlers of the same
 *   type in its scope: Tack never wrote them, so it never removes them, and writes its own beside
 *   them.
 *
 * A missing handler with no such handler was removed.
 */
export const editedHandlers = (
  document: SettingsDocument,
  entries: ReadonlyArray<HookEntry>,
  owned: ReadonlyArray<PlacedHandler>,
  claimed: ReadonlyArray<PlacedHandler>,
) => {
  const missing = handlersOf(entries).filter(
    (placed) => holdsBeyond(document, claimed, placed) === false,
  );
  const unowned = [...new Set(missing.map(({ event }) => event))].flatMap((event) =>
    handlersUnder(document, event).filter((placed) =>
      owned.every((each) => samePlacedHandler(each, placed) === false),
    ),
  );
  const runs = missing.map((recorded) => {
    const run = runOf(recorded.handler);
    const sameRun =
      run === undefined
        ? []
        : unowned.filter(
            (placed) =>
              placed.event === recorded.event && deepStrictEqual(runOf(placed.handler), run),
          );
    return { recorded, run, sameRun };
  });
  // A handler that runs the same thing as one recorded handler is that one's, not another's.
  const taken = new Set(runs.flatMap(({ sameRun }) => (sameRun.length === 1 ? sameRun : [])));
  const found = runs.map(({ recorded, run, sameRun }) => {
    if (sameRun.length > 0 || run === undefined)
      return { recorded, candidates: sameRun, beside: [] };
    const sameType = unowned.filter(
      (placed) =>
        taken.has(placed) === false &&
        placed.event === recorded.event &&
        sameScope(placed.scope, recorded.scope) &&
        runOf(placed.handler)?.type === run.type,
    );
    return { recorded, candidates: [], beside: sameType };
  });
  return {
    missing,
    replaces: [
      ...new Set(found.flatMap(({ candidates }) => (candidates.length === 1 ? candidates : []))),
    ],
    ambiguous: found.flatMap(({ recorded, candidates }) =>
      candidates.length > 1 ? [recorded] : [],
    ),
    beside: [...new Set(found.flatMap(({ beside }) => beside))],
  };
};

/**
 * The document with its `hooks` replaced. A `hooks` that Tack's removal left with no event goes;
 * the operator's own empty `hooks` stays, and none is added. Every other key keeps its place and
 * its value.
 */
const withHooks = (document: SettingsDocument, hooks: SettingsHooks): SettingsDocument => {
  if (Object.keys(hooks).length > 0) return { ...document, hooks };
  return Object.keys(document.hooks ?? {}).length === 0
    ? document
    : Object.fromEntries(Object.entries(document).filter(([key]) => key !== "hooks"));
};

/**
 * The hooks without one handler: taken from the first group of its scope that holds it, and that
 * group goes when it is left with no handler, and its event when it is left with no group. Every
 * other group and event keeps its handlers and its place, an operator's own empty list included.
 */
const withoutHandler = (hooks: SettingsHooks, placed: PlacedHandler): SettingsHooks => {
  const groups = groupsUnder(hooks, placed.event);
  const found = holdersOf(hooks, placed)[0];
  if (found === undefined) return hooks;
  const rest = found.parts.handlers.toSpliced(found.first, 1);
  const left =
    rest.length === 0
      ? groups.toSpliced(found.at, 1)
      : groups.with(found.at, { ...found.parts.group, hooks: rest });
  return left.length === 0
    ? Object.fromEntries(Object.entries(hooks).filter(([event]) => event !== placed.event))
    : { ...hooks, [placed.event]: left };
};

/**
 * The document without the handlers, wherever the groups of their scope hold them now. A copy that
 * one of the `claimed` handlers, those of the hooks that stay, accounts for is never taken.
 */
export const withoutHandlers = (
  document: SettingsDocument,
  handlers: ReadonlyArray<PlacedHandler>,
  claimed: ReadonlyArray<PlacedHandler>,
): SettingsDocument =>
  withHooks(
    document,
    handlers.reduce<SettingsHooks>(
      (hooks, placed) =>
        holdsBeyond({ hooks }, claimed, placed) ? withoutHandler(hooks, placed) : hooks,
      document.hooks ?? {},
    ),
  );

/**
 * The document with the entries added, each as its own matcher group at the end of its event, so
 * no group Tack does not own ever takes a handler of Tack's.
 */
export const withEntries = (
  document: SettingsDocument,
  entries: ReadonlyArray<HookEntry>,
): SettingsDocument =>
  withHooks(
    document,
    entries.reduce<SettingsHooks>(
      (hooks, entry) => ({
        ...hooks,
        [entry.event]: [...groupsUnder(hooks, entry.event), entry.group],
      }),
      document.hooks ?? {},
    ),
  );

/** The indentation of a JSON text: that of its first indented line, or two spaces. */
const indentationOf = (text: string) => /^([ \t]+)\S/m.exec(text)?.[1] ?? "  ";

/** Writes a document as the text it was read from was laid out, with a final newline. */
export const settingsText = (document: SettingsDocument, previous: string | undefined) =>
  `${JSON.stringify(document, null, previous === undefined ? "  " : indentationOf(previous))}\n`;
