import { describe, expect, it } from "@effect/vitest";
import type { SettingsEntryRecord } from "./record-schema.ts";
import {
  actionResource,
  documentAfter,
  planSettingsFile,
  recordsAfter,
  type SettingsFileInput,
  type SettingsObservation,
} from "./planning.ts";

const home = "/Users/ada";
const settingsPath = `${home}/.claude/settings.json`;
const target = { _tag: "user", canonicalPath: home } as const;
const source = "00000000-0000-4000-8000-000000000001";
const hook = (name: string) => ({ kind: "hook", name, sourceRegistrationId: source }) as const;
const group = (command: string) => ({ hooks: [{ type: "command", command }] });
const entry = (command: string) => ({ event: "UserPromptSubmit", group: group(command) });
const record = (name: string, command: string): SettingsEntryRecord => ({
  settingsPath,
  adapter: "claude",
  target,
  resource: hook(name),
  entries: [entry(command)],
});
const holding = (...commands: ReadonlyArray<string>): SettingsObservation => ({
  _tag: "document",
  document: { model: "opus", hooks: { UserPromptSubmit: commands.map(group) } },
});

const plan = (input: Partial<SettingsFileInput>) =>
  planSettingsFile({
    settingsPath,
    adapter: "claude",
    target,
    selected: [],
    records: [],
    observation: { _tag: "absent" },
    force: false,
    // By default every record of the file is in scope, so its entries are all Tack owns there.
    fileRecords: input.records ?? [],
    ...input,
  });

/** A command handler as the planner places it: under its event, with its group's other keys. */
const placed = (command: string, scope: Readonly<Record<string, string>> = {}) => ({
  event: "UserPromptSubmit",
  scope,
  handler: { type: "command", command },
});

const review = { resource: hook("review"), entries: [entry("review")] };
/** One group of two handlers, `review` then `lint`. */
const pairEntry = {
  event: "UserPromptSubmit",
  group: { hooks: [...group("review").hooks, ...group("lint").hooks] },
};
/** An entry whose `review` handler has a timeout. */
const timed = (timeout: number) => ({
  event: "UserPromptSubmit",
  group: { hooks: [{ type: "command", command: "review", timeout }] },
});
/** `timed(30)`'s handler with its timeout edited: it runs the same command, so it is an edited copy. */
const retimed = { type: "command", command: "review", timeout: 60 };
/** A handler Tack never wrote that shares the type, the place and the timeout of `timed(30)`'s. */
const edited = { type: "command", command: "mine", timeout: 30 };
/** A record of two groups, the second of which someone changed to `review --mine`. */
const partlyChanged = {
  ...record("review", "review"),
  entries: [entry("review"), entry("review --all")],
};

describe("planning one settings file", () => {
  it.each([
    {
      case: "writes a selected hook into a file that does not exist yet",
      input: { selected: [review] },
      actions: [{ _tag: "entry-add", resource: hook("review"), entries: [entry("review")] }],
      conflicts: [],
    },
    {
      case: "leaves a selected hook the file holds as recorded",
      input: {
        selected: [review],
        records: [record("review", "review")],
        observation: holding("review"),
      },
      actions: [],
      conflicts: [],
    },
    {
      case: "replaces a hook whose source changed it",
      input: {
        selected: [{ resource: hook("review"), entries: [entry("review --all")] }],
        records: [record("review", "review")],
        observation: holding("review"),
      },
      actions: [
        {
          _tag: "entry-replace",
          record: record("review", "review"),
          entries: [entry("review --all")],
          replaces: [],
          ambiguous: [],
          beside: [],
        },
      ],
      conflicts: [],
    },
    {
      case: "keeps a recorded hook someone changed, and reports the handler it no longer holds",
      input: {
        selected: [review],
        records: [record("review", "review")],
        observation: holding("mine"),
      },
      actions: [],
      conflicts: [
        {
          _tag: "settings-entry-drift",
          record: record("review", "review"),
          entries: [entry("review")],
          missing: [placed("review")],
        },
      ],
    },
    // With --force, Tack writes the hook again in place of the copy someone edited, and only that.
    {
      // Only a handler that runs Tack's command is Tack's: any other may be the user's own.
      case: "never replaces with --force a handler that runs another command, whatever else it shares",
      input: {
        selected: [{ resource: hook("review"), entries: [timed(30)] }],
        records: [{ ...record("review", "review"), entries: [timed(30)] }],
        observation: {
          _tag: "document",
          document: { hooks: { UserPromptSubmit: [{ hooks: [edited] }] } },
        },
        force: true,
      },
      actions: [
        {
          _tag: "entry-replace",
          record: { ...record("review", "review"), entries: [timed(30)] },
          entries: [timed(30)],
          replaces: [],
          ambiguous: [],
          beside: [{ ...placed("mine"), handler: edited }],
        },
      ],
      conflicts: [],
    },
    {
      // A handler that shares only its type with Tack's may predate Tack: Tack writes beside it.
      case: "never replaces with --force a handler Tack never wrote, in the place of one it deleted",
      input: {
        selected: [review],
        records: [record("review", "review")],
        observation: holding("user-own"),
        force: true,
      },
      actions: [
        {
          _tag: "entry-replace",
          record: record("review", "review"),
          entries: [entry("review")],
          replaces: [],
          ambiguous: [],
          beside: [placed("user-own")],
        },
      ],
      conflicts: [],
    },
    {
      case: "replaces with --force the handler that runs the same command, whose timeout was edited",
      input: {
        selected: [{ resource: hook("review"), entries: [timed(30)] }],
        records: [{ ...record("review", "review"), entries: [timed(30)] }],
        observation: {
          _tag: "document",
          document: { hooks: { UserPromptSubmit: [group("theirs"), timed(60).group] } },
        },
        force: true,
      },
      actions: [
        {
          _tag: "entry-replace",
          record: { ...record("review", "review"), entries: [timed(30)] },
          entries: [timed(30)],
          replaces: [{ ...placed("review"), handler: timed(60).group.hooks[0] }],
          ambiguous: [],
          beside: [],
        },
      ],
      conflicts: [],
    },
    {
      case: "replaces with --force the handler that runs the same command under another matcher",
      input: {
        selected: [review],
        records: [record("review", "review")],
        observation: {
          _tag: "document",
          document: {
            hooks: { UserPromptSubmit: [group("theirs"), { matcher: "x", ...group("review") }] },
          },
        },
        force: true,
      },
      actions: [
        {
          _tag: "entry-replace",
          record: record("review", "review"),
          entries: [entry("review")],
          replaces: [placed("review", { matcher: "x" })],
          ambiguous: [],
          beside: [],
        },
      ],
      conflicts: [],
    },
    {
      case: "replaces nothing with --force for a handler someone deleted",
      input: {
        selected: [{ resource: hook("review"), entries: [pairEntry] }],
        records: [{ ...record("review", "review"), entries: [pairEntry] }],
        observation: holding("review"),
        force: true,
      },
      actions: [
        {
          _tag: "entry-replace",
          record: { ...record("review", "review"), entries: [pairEntry] },
          entries: [pairEntry],
          replaces: [],
          ambiguous: [],
          beside: [],
        },
      ],
      conflicts: [],
    },
    {
      case: "replaces nothing with --force when the scope holds several handlers it could be",
      input: {
        selected: [{ resource: hook("review"), entries: [timed(30)] }],
        records: [{ ...record("review", "review"), entries: [timed(30)] }],
        observation: {
          _tag: "document",
          document: {
            hooks: { UserPromptSubmit: [{ hooks: [retimed, { ...retimed, timeout: 90 }] }] },
          },
        },
        force: true,
      },
      actions: [
        {
          _tag: "entry-replace",
          record: { ...record("review", "review"), entries: [timed(30)] },
          entries: [timed(30)],
          replaces: [],
          ambiguous: [{ ...placed("review"), handler: timed(30).group.hooks[0] }],
          beside: [],
        },
      ],
      conflicts: [],
    },
    {
      case: "never replaces with --force a handler another record of the file holds",
      input: {
        selected: [review, { resource: hook("lint"), entries: [entry("lint")] }],
        records: [record("review", "review"), record("lint", "lint")],
        observation: holding("lint"),
        force: true,
      },
      actions: [
        {
          _tag: "entry-replace",
          record: record("review", "review"),
          entries: [entry("review")],
          replaces: [],
          ambiguous: [],
          beside: [],
        },
      ],
      conflicts: [],
    },
    {
      case: "leaves a hook someone else already wrote to them",
      input: { selected: [review], observation: holding("review") },
      actions: [],
      conflicts: [{ _tag: "settings-entry-foreign", resource: hook("review") }],
    },
    {
      case: "adopts with --force a hook someone else wrote exactly as declared",
      input: { selected: [review], observation: holding("review"), force: true },
      actions: [{ _tag: "entry-adopt", resource: hook("review"), entries: [entry("review")] }],
      conflicts: [],
    },
    {
      case: "adopts nothing with --force when the file holds only part of the hook",
      input: {
        selected: [{ resource: hook("review"), entries: [entry("review"), entry("lint")] }],
        observation: holding("review"),
        force: true,
      },
      actions: [],
      conflicts: [{ _tag: "settings-entry-foreign", resource: hook("review") }],
    },
    {
      case: "writes a hook whose group is the one Tack wrote for another hook",
      input: {
        selected: [review, { resource: hook("twin"), entries: [entry("review")] }],
        records: [record("review", "review")],
        observation: holding("review"),
      },
      actions: [{ _tag: "entry-add", resource: hook("twin"), entries: [entry("review")] }],
      conflicts: [],
    },
    {
      case: "counts a group Tack wrote for a hook of another source as Tack's",
      input: {
        selected: [review],
        fileRecords: [record("twin", "review")],
        observation: holding("review"),
      },
      actions: [{ _tag: "entry-add", resource: hook("review"), entries: [entry("review")] }],
      conflicts: [],
    },
    {
      case: "removes a deselected hook the file holds as recorded",
      input: { records: [record("review", "review")], observation: holding("review", "theirs") },
      actions: [{ _tag: "entry-remove", record: record("review", "review"), left: [] }],
      conflicts: [],
    },
    {
      case: "forgets a deselected hook the file no longer holds",
      input: {
        records: [record("review", "review")],
        observation: { _tag: "document", document: { hooks: { Stop: [group("theirs")] } } },
      },
      actions: [
        { _tag: "entry-retire", record: record("review", "review"), reason: "absent", left: [] },
      ],
      conflicts: [],
    },
    {
      case: "forgets as changed a deselected hook whose handler someone edited, which stays",
      input: {
        records: [{ ...record("review", "review"), entries: [timed(30)] }],
        observation: {
          _tag: "document",
          document: { hooks: { UserPromptSubmit: [{ hooks: [retimed] }] } },
        },
      },
      actions: [
        {
          _tag: "entry-retire",
          record: { ...record("review", "review"), entries: [timed(30)] },
          reason: "changed",
          left: [{ ...placed("review"), handler: retimed }],
        },
      ],
      conflicts: [],
    },
    // Claude Code runs a group with no matcher, an empty one or `*` on every occurrence of its event.
    {
      case: "removes a deselected hook whose group someone gave a matcher that matches all",
      input: {
        records: [record("review", "review")],
        observation: {
          _tag: "document",
          document: { hooks: { UserPromptSubmit: [{ matcher: "", ...group("review") }] } },
        },
      },
      actions: [{ _tag: "entry-remove", record: record("review", "review"), left: [] }],
      conflicts: [],
    },
    {
      case: "keeps a hook whose group someone gave a matcher that matches all",
      input: {
        selected: [review],
        records: [record("review", "review")],
        observation: {
          _tag: "document",
          document: { hooks: { UserPromptSubmit: [{ matcher: "*", ...group("review") }] } },
        },
      },
      actions: [],
      conflicts: [],
    },
    {
      case: "removes what a deselected hook still holds as recorded when someone changed the rest",
      input: { records: [partlyChanged], observation: holding("review", "review --mine") },
      actions: [{ _tag: "entry-remove", record: partlyChanged, left: [] }],
      conflicts: [],
    },
    {
      // As when every handler was edited, the edited copy left running is named.
      case: "names the edited copy a deselected hook leaves running when someone changed part of it",
      input: {
        records: [{ ...record("review", "review"), entries: [entry("lint"), timed(30)] }],
        observation: {
          _tag: "document",
          document: { hooks: { UserPromptSubmit: [group("lint"), { hooks: [retimed] }] } },
        },
      },
      actions: [
        {
          _tag: "entry-remove",
          record: { ...record("review", "review"), entries: [entry("lint"), timed(30)] },
          left: [{ ...placed("review"), handler: retimed }],
        },
      ],
      conflicts: [],
    },
    {
      case: "touches nothing in a file it cannot read",
      input: {
        selected: [review],
        records: [record("old", "old")],
        observation: { _tag: "unreadable", issue: "not-json" },
      },
      actions: [],
      conflicts: [{ _tag: "settings-file-unreadable", issue: "not-json", hooks: ["old"] }],
    },
    // A harness, another tool or a person rewrites the file. What still runs as written is kept.
    {
      case: "keeps a hook the harness re-serialized, with its keys and events reordered",
      input: {
        selected: [review],
        records: [record("review", "review")],
        observation: {
          _tag: "document",
          document: {
            hooks: {
              Stop: [group("say done")],
              UserPromptSubmit: [{ hooks: [{ command: "review", type: "command" }] }],
            },
            model: "opus",
          },
        },
      },
      actions: [],
      conflicts: [],
    },
    {
      case: "keeps a hook whose handler someone merged into their own group",
      input: {
        selected: [review],
        records: [record("review", "review")],
        observation: {
          _tag: "document",
          document: {
            hooks: {
              UserPromptSubmit: [
                { hooks: [{ type: "command", command: "say" }, ...group("review").hooks] },
              ],
            },
          },
        },
      },
      actions: [],
      conflicts: [],
    },
    {
      case: "keeps a hook someone copied, and leaves the copy theirs",
      input: {
        selected: [review],
        records: [record("review", "review")],
        observation: holding("review", "review"),
      },
      actions: [],
      conflicts: [],
    },
    {
      case: "reports a handler someone edited as drift",
      input: {
        selected: [review],
        records: [record("review", "review")],
        observation: holding("review --all"),
      },
      actions: [],
      conflicts: [
        {
          _tag: "settings-entry-drift",
          record: record("review", "review"),
          entries: [entry("review")],
          missing: [placed("review")],
        },
      ],
    },
    {
      case: "reports a group moved under another matcher as drift",
      input: {
        selected: [review],
        records: [record("review", "review")],
        observation: {
          _tag: "document",
          document: { hooks: { UserPromptSubmit: [{ ...group("review"), matcher: "x" }] } },
        },
      },
      actions: [],
      conflicts: [
        {
          _tag: "settings-entry-drift",
          record: record("review", "review"),
          entries: [entry("review")],
          missing: [placed("review")],
        },
      ],
    },
    {
      case: "keeps a hook whose group someone split into one group per handler",
      input: {
        selected: [{ resource: hook("review"), entries: [pairEntry] }],
        records: [{ ...record("review", "review"), entries: [pairEntry] }],
        observation: holding("review", "lint"),
      },
      actions: [],
      conflicts: [],
    },
    {
      case: "reports a group moved to another event as drift",
      input: {
        selected: [review],
        records: [record("review", "review")],
        observation: { _tag: "document", document: { hooks: { Stop: [group("review")] } } },
      },
      actions: [],
      conflicts: [
        {
          _tag: "settings-entry-drift",
          record: record("review", "review"),
          entries: [entry("review")],
          missing: [placed("review")],
        },
      ],
    },
    {
      case: "reports a group someone removed as drift",
      input: {
        selected: [review],
        records: [record("review", "review")],
        observation: holding("theirs"),
      },
      actions: [],
      conflicts: [
        {
          _tag: "settings-entry-drift",
          record: record("review", "review"),
          entries: [entry("review")],
          missing: [placed("review")],
        },
      ],
    },
  ] satisfies ReadonlyArray<{
    case: string;
    input: Partial<SettingsFileInput>;
    actions: unknown;
    conflicts: unknown;
  }>)("$case", ({ input, actions, conflicts }) => {
    expect(plan(input)).toEqual({
      settingsPath,
      adapter: "claude",
      target,
      actions,
      conflicts,
      skipped: [],
    });
  });
});

describe("applying one settings file's plan", () => {
  const filePlan = plan({
    selected: [review, { resource: hook("lint"), entries: [entry("lint --all")] }],
    records: [record("lint", "lint"), record("old", "old")],
    observation: holding("theirs", "lint", "old"),
  });

  it("removes what it replaces or removes, then adds, and keeps the operator's groups and keys", () => {
    expect(filePlan.actions.map((action) => action._tag)).toEqual([
      "entry-add",
      "entry-replace",
      "entry-remove",
    ]);
    expect(
      documentAfter(
        {
          model: "opus",
          hooks: { UserPromptSubmit: [group("theirs"), group("lint"), group("old")] },
        },
        filePlan.actions,
        [record("lint", "lint"), record("old", "old")],
      ),
    ).toEqual({
      model: "opus",
      hooks: {
        UserPromptSubmit: [group("theirs"), group("review"), group("lint --all")],
      },
    });
  });

  it("records what each action leaves and keeps every other record", () => {
    const elsewhere = { ...record("elsewhere", "x"), settingsPath: `${home}/other.json` };
    expect(
      recordsAfter([record("lint", "lint"), record("old", "old"), elsewhere], filePlan),
    ).toEqual([
      elsewhere,
      record("review", "review"),
      { ...record("lint", "lint"), entries: [entry("lint --all")] },
    ]);
  });

  it("skips a hook naming an event the harness never runs, and removes what it wrote before", () => {
    const notify = {
      resource: hook("notify"),
      entries: [{ event: "Notification", group: group("n") }],
    };
    const codex = plan({
      selected: [review, notify],
      records: [{ ...record("notify", "n"), entries: notify.entries }],
      observation: {
        _tag: "document",
        document: { hooks: { Notification: [group("n")] } },
      },
      events: ["UserPromptSubmit", "Stop"],
    });
    expect(codex.skipped).toEqual([
      { resource: hook("notify"), events: ["Notification"], handlerTypes: [], handlerKeys: [] },
    ]);
    expect(codex.actions.map((action) => action._tag)).toEqual(["entry-add", "entry-remove"]);
    expect(plan({ selected: [notify] }).skipped).toEqual([]);
  });

  // A harness that runs only some handler types, and only some keys of each, as Codex does.
  const handlers = { command: ["type", "command", "timeout"] };
  const withHandlers = (
    ...hooks: ReadonlyArray<string | Readonly<Record<string, string | number | boolean>>>
  ) => ({
    resource: hook("check"),
    entries: [{ event: "Stop", group: { matcher: "*", hooks: [...hooks] } }],
  });
  it.each([
    {
      case: "a handler of a type the harness does not run",
      hook: withHandlers({ type: "command", command: "x" }, { type: "prompt", prompt: "Check" }),
      handlerTypes: ["prompt"],
      handlerKeys: [],
    },
    {
      case: "a handler key the harness does not run",
      hook: withHandlers({ type: "command", command: "x", asyncRewake: true, shell: "bash" }),
      handlerTypes: [],
      handlerKeys: ["asyncRewake", "shell"],
    },
    {
      case: "a handler that is no object",
      hook: withHandlers("say done"),
      handlerTypes: ["undefined"],
      handlerKeys: [],
    },
  ])("skips a hook with $case", ({ hook: check, handlerTypes, handlerKeys }) => {
    const skipping = plan({ selected: [review, check], handlers });
    expect(skipping.skipped).toEqual([
      { resource: hook("check"), events: [], handlerTypes, handlerKeys },
    ]);
    expect(skipping.actions.map(actionResource)).toEqual([hook("review")]);
    // A harness that runs Claude Code's whole format takes the same hook.
    expect(plan({ selected: [check] }).skipped).toEqual([]);
  });

  it("writes a hook whose every handler the harness runs with every key", () => {
    const check = withHandlers({ type: "command", command: "x", timeout: 5 });
    expect(plan({ selected: [check], handlers })).toMatchObject({
      actions: [{ _tag: "entry-add", resource: hook("check") }],
      skipped: [],
    });
  });

  it("removes a deselected hook's handlers it still holds, and leaves a changed one", () => {
    const removal = plan({ records: [partlyChanged], observation: holding("review", "mine") });
    const document = {
      hooks: { UserPromptSubmit: [group("review"), group("mine"), group("review --mine")] },
    };
    expect(documentAfter(document, removal.actions, [partlyChanged])).toEqual({
      hooks: { UserPromptSubmit: [group("mine"), group("review --mine")] },
    });
    expect(recordsAfter([partlyChanged], removal)).toEqual([]);
  });

  it.each([
    ["a timeout", timed(30), { hooks: [retimed] }],
    ["a matcher", entry("review"), { matcher: "x", ...group("review") }],
  ])(
    "writes with --force a hook whose %s someone edited in place of the edited handler",
    (_label, recorded, editedGroup) => {
      // The operator's own handler runs under another matcher, so it is not the edited one.
      const theirs = { matcher: "Edit", ...group("theirs") };
      const document = { hooks: { UserPromptSubmit: [theirs, editedGroup] } };
      const records = [{ ...record("review", "review"), entries: [recorded] }];
      const forced = plan({
        selected: [{ resource: hook("review"), entries: [recorded] }],
        records,
        observation: { _tag: "document", document },
        force: true,
      });
      expect(documentAfter(document, forced.actions, records)).toEqual({
        hooks: { UserPromptSubmit: [theirs, recorded.group] },
      });
    },
  );

  it("writes with --force beside a handler Tack never wrote, in the place of one it deleted", () => {
    // The user's own Stop handler predates Tack's, which the user then deleted.
    const own = group("user-own-stop");
    const document = { hooks: { UserPromptSubmit: [own] } };
    const forced = plan({
      selected: [review],
      records: [record("review", "review")],
      observation: { _tag: "document", document },
      force: true,
    });
    expect(documentAfter(document, forced.actions, [record("review", "review")])).toEqual({
      hooks: { UserPromptSubmit: [own, group("review")] },
    });
  });

  it("records an adopted hook and writes nothing for it", () => {
    const adopted = plan({ selected: [review], observation: holding("review"), force: true });
    const document = { hooks: { UserPromptSubmit: [group("review")] } };
    expect(documentAfter(document, adopted.actions, [])).toEqual(document);
    expect(recordsAfter([], adopted)).toEqual([record("review", "review")]);
  });
});

// Equal handlers carry no mark of whose they are: the file can hold fewer copies than Tack recorded,
// and a removal then takes none that the record of a hook that stays claims.
describe("equal handlers of several hooks", () => {
  const lint = entry("lint");
  const retimedLint = { hooks: [{ type: "command", command: "lint", timeout: 60 }] };
  const recordOf = (name: string, ...entries: SettingsEntryRecord["entries"]) => ({
    ...record(name, "lint"),
    entries,
  });
  const selectedOf = ({ resource, entries }: SettingsEntryRecord) => ({ resource, entries });
  const [a, b, c] = [recordOf("a", lint), recordOf("b", lint), recordOf("c", lint)];
  /** A hook whose own handler is `lint`'s with another timeout. */
  const slow = {
    resource: hook("slow"),
    entries: [{ event: "UserPromptSubmit", group: retimedLint }],
  };

  it.each<{
    readonly case: string;
    readonly input: Partial<SettingsFileInput>;
    readonly held: ReadonlyArray<ReturnType<typeof group>>;
    readonly actions: ReadonlyArray<object>;
    readonly after: ReadonlyArray<ReturnType<typeof group>>;
  }>([
    {
      case: "takes one copy for the hook that leaves when the file holds one for each",
      input: { selected: [selectedOf(b)], records: [a, b] },
      held: [group("lint"), group("lint")],
      actions: [{ _tag: "entry-remove", record: a }],
      after: [group("lint")],
    },
    {
      case: "only forgets the hook that leaves when the one copy left is the other's",
      input: { selected: [selectedOf(b)], records: [a, b] },
      held: [group("lint")],
      actions: [{ _tag: "entry-retire", record: a, reason: "absent", left: [] }],
      after: [group("lint")],
    },
    {
      case: "leaves two hooks the two copies a third one leaves behind",
      input: { selected: [selectedOf(b), selectedOf(c)], records: [a, b, c] },
      held: [group("lint"), group("lint")],
      actions: [{ _tag: "entry-retire", record: a }],
      after: [group("lint"), group("lint")],
    },
    {
      case: "takes the last copy once every hook that claims it leaves",
      input: { records: [a, b] },
      held: [group("theirs"), group("lint")],
      actions: [
        { _tag: "entry-remove", record: a },
        { _tag: "entry-remove", record: b },
      ],
      after: [group("theirs")],
    },
    {
      case: "ends each record of one hook whose file they spell in two ways",
      input: { records: [a, { ...a, settingsPath: "/linked/.claude/settings.json" }] },
      held: [group("theirs"), group("lint")],
      actions: [
        { _tag: "entry-remove", record: a },
        { _tag: "entry-remove", record: { settingsPath: "/linked/.claude/settings.json" } },
      ],
      after: [group("theirs")],
    },
    {
      case: "keeps the copy of a hook of a source the sync does not cover",
      input: { records: [a], fileRecords: [a, b] },
      held: [group("lint")],
      actions: [{ _tag: "entry-retire", record: a }],
      after: [group("lint")],
    },
    {
      case: "names the edited copy a leaving hook leaves, beside the copy of the other",
      input: { selected: [selectedOf(c)], records: [b, c] },
      held: [retimedLint, group("lint")],
      actions: [{ _tag: "entry-retire", record: b, reason: "changed" }],
      after: [retimedLint, group("lint")],
    },
    {
      case: "takes the other handlers of a leaving hook, and not the one another hook claims",
      input: {
        selected: [selectedOf(b)],
        records: [recordOf("a", lint, entry("review")), b],
      },
      held: [group("lint"), group("review")],
      actions: [{ _tag: "entry-remove", left: [] }],
      after: [group("lint")],
    },
    {
      case: "takes one of the copies a hook writes twice, and leaves the other hook's",
      input: { selected: [selectedOf(b)], records: [recordOf("a", lint, lint), b] },
      held: [group("lint"), group("lint")],
      actions: [{ _tag: "entry-remove" }],
      after: [group("lint")],
    },
    {
      case: "rewrites a hook its source changed, and leaves the copy of the other",
      input: {
        selected: [selectedOf(a), { ...selectedOf(b), entries: [entry("fmt")] }],
        records: [a, b],
      },
      held: [group("lint")],
      actions: [{ _tag: "entry-replace", record: b }],
      after: [group("lint"), group("fmt")],
    },
    {
      case: "never takes with --force a handler it adopts for one hook for another's edited copy",
      input: { selected: [selectedOf(a), slow], records: [a], force: true },
      held: [retimedLint],
      actions: [
        { _tag: "entry-replace", record: a, replaces: [], ambiguous: [], beside: [] },
        { _tag: "entry-adopt", resource: slow.resource },
      ],
      after: [retimedLint, group("lint")],
    },
    {
      case: "never names a handler it adopts as the edited copy a leaving hook leaves",
      input: { selected: [slow], records: [a], force: true },
      held: [retimedLint],
      actions: [
        { _tag: "entry-adopt", resource: slow.resource },
        { _tag: "entry-retire", record: a, reason: "absent", left: [] },
      ],
      after: [retimedLint],
    },
    {
      case: "never says a leaving hook leaves the edited copy it replaces for another hook",
      input: { selected: [selectedOf(b)], records: [a, b], force: true },
      held: [retimedLint],
      actions: [
        { _tag: "entry-replace", record: b, replaces: [{ handler: retimedLint.hooks[0] }] },
        { _tag: "entry-retire", record: a, reason: "absent", left: [] },
      ],
      after: [group("lint")],
    },
  ])("$case", ({ input, held, actions, after }) => {
    const document = { hooks: { UserPromptSubmit: held } };
    const planned = plan({ ...input, observation: { _tag: "document", document } });
    expect(planned.conflicts).toEqual([]);
    expect(planned.actions).toMatchObject(actions);
    expect(
      documentAfter(document, planned.actions, input.fileRecords ?? input.records ?? []),
    ).toEqual({ hooks: { UserPromptSubmit: after } });
  });
});
