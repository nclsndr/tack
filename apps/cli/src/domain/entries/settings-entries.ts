import { Schema } from "effect";
import { deepStrictEqual, isPlainObject } from "../identity/portable.ts";
import { HookGroupSchema, type HookEvents } from "../sources/catalog-schema.ts";

/**
 * One entry Tack writes into a harness's settings file for a hook: one matcher group under one
 * event, exactly as the hook declares it. Tack finds it again by its whole content, so it adds no
 * marker of its own to what the harness reads.
 */
const HookEntrySchema = Schema.Struct({
  event: Schema.String.check(Schema.isMinLength(1)),
  group: HookGroupSchema,
});
/** One matcher group under one event. */
export type HookEntry = typeof HookEntrySchema.Type;

/** The entries of one hook in one settings file: at least one, as every hook writes one. */
export const HookEntriesSchema = Schema.Array(HookEntrySchema).check(Schema.isMinLength(1));

/** The entries a hook writes: every matcher group of every event, in the order the hook lists them. */
export const hookEntriesOf = (hooks: HookEvents): ReadonlyArray<HookEntry> =>
  Object.entries(hooks).flatMap(([event, groups]) => groups.map((group) => ({ event, group })));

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
type SettingsHooks = Readonly<Record<string, ReadonlyArray<unknown>>>;

/**
 * A settings document: a JSON object whose keys belong to the harness, Tack's entries among them,
 * and whose `hooks`, when present, lists the matcher groups of each event.
 */
export type SettingsDocument = { readonly hooks?: SettingsHooks; readonly [key: string]: unknown };

/**
 * Reads a parsed settings file as a document that can take Tack's entries, or says why it cannot:
 * it must be a JSON object, and its `hooks`, when present, an object whose every value is a list.
 * Tack does not repair a file the harness itself cannot read.
 */
export const readSettingsDocument = (
  value: unknown,
): { readonly document: SettingsDocument } | { readonly issue: SettingsIssue } => {
  if (isPlainObject(value) === false) return { issue: "not-an-object" };
  const { hooks } = value;
  if (hooks === undefined) return { document: value };
  if (isPlainObject(hooks) === false) return { issue: "hooks-not-an-object" };
  const events = Object.entries(hooks);
  const lists = events.flatMap(([event, groups]) =>
    Array.isArray(groups) ? [[event, groups] as const] : [],
  );
  return lists.length === events.length
    ? { document: { ...value, hooks: Object.fromEntries(lists) } }
    : { issue: "event-not-a-list" };
};

/** How many matcher groups equal to the entry the document holds under its event. */
export const countEntry = (document: SettingsDocument, entry: HookEntry) =>
  (document.hooks?.[entry.event] ?? []).filter((group) => deepStrictEqual(group, entry.group))
    .length;

/** Whether the document holds the entry: a matcher group equal to it under its event. */
export const holdsEntry = (document: SettingsDocument, entry: HookEntry) =>
  countEntry(document, entry) > 0;

/**
 * The document with its `hooks` replaced. An event left with no group goes, and so does a `hooks`
 * left with no event. Every other key keeps its place and its value.
 */
const withHooks = (document: SettingsDocument, hooks: SettingsHooks): SettingsDocument => {
  const events = Object.fromEntries(
    Object.entries(hooks).filter(([, groups]) => groups.length > 0),
  );
  return Object.keys(events).length > 0
    ? { ...document, hooks: events }
    : Object.fromEntries(Object.entries(document).filter(([key]) => key !== "hooks"));
};

/** The document without the entries: the first matcher group equal to each one is removed. */
export const withoutEntries = (
  document: SettingsDocument,
  entries: ReadonlyArray<HookEntry>,
): SettingsDocument =>
  withHooks(
    document,
    entries.reduce<SettingsHooks>((hooks, entry) => {
      const groups = hooks[entry.event] ?? [];
      const index = groups.findIndex((group) => deepStrictEqual(group, entry.group));
      return index === -1 ? hooks : { ...hooks, [entry.event]: groups.toSpliced(index, 1) };
    }, document.hooks ?? {}),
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
      (hooks, entry) => ({ ...hooks, [entry.event]: [...(hooks[entry.event] ?? []), entry.group] }),
      document.hooks ?? {},
    ),
  );

/** The indentation of a JSON text: that of its first indented line, or two spaces. */
const indentationOf = (text: string) => /^([ \t]+)\S/m.exec(text)?.[1] ?? "  ";

/** Writes a document as the text it was read from was laid out, with a final newline. */
export const settingsText = (document: SettingsDocument, previous: string | undefined) =>
  `${JSON.stringify(document, null, previous === undefined ? "  " : indentationOf(previous))}\n`;
