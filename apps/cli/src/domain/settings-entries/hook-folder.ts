import { shellWord } from "@tackup/definitions";
import type { Schema } from "effect";
import { jsonRecordOf } from "../identity/portable.ts";
import type { HookEvents } from "../sources/catalog-schema.ts";

/** What a hook's command writes for its hook folder: the folder that holds the hook's file. */
export const hookFolderPlaceholder = "${TACK_HOOK_DIR}";

/** Whether the shell sees the placeholder outside quotes, or inside single or double ones. */
type Quoting = "none" | "single" | "double";

/**
 * What a command does with a path: starts it as a `program`, takes it as an `argument`, or sends its
 * `output` there.
 */
type PathRole = "program" | "argument" | "output";

/** One placeholder of a command: where it is, how it is quoted, and the path its word makes. */
type Placement = {
  readonly at: number;
  readonly quoting: Quoting;
  readonly role: PathRole;
  /** What follows the hook folder in the word; undefined when only the running shell knows it. */
  rest: string | undefined;
};

/** How the shell of a handler escapes a character, and writes a path in each quoting. */
type ShellDialect = {
  readonly escape: string;
  readonly quotes: Readonly<Record<Quoting, (path: string) => string>>;
};

const posixShell: ShellDialect = {
  escape: "\\",
  quotes: {
    none: shellWord,
    single: (path) => path.replaceAll("'", () => `'\\''`),
    double: (path) => path.replaceAll(/[\\"$`]/g, (character) => `\\${character}`),
  },
};

const powerShell: ShellDialect = {
  escape: "`",
  quotes: {
    // PowerShell runs no quoted word as a program, so each character is escaped on its own.
    none: (path) => path.replaceAll(/[^\w@%+=:,./-]/g, (character) => `\`${character}`),
    single: (path) => path.replaceAll("'", "''"),
    double: (path) => path.replaceAll(/["$`]/g, (character) => `\`${character}`),
  },
};

/** One word of a command while it is read: the text before its placeholder, then its placement. */
type Word = {
  before: string;
  readable: boolean;
  readonly role: PathRole;
  placement: Placement | undefined;
};

/** One command line, or one substitution inside it, while it is read. */
type Scope = {
  quoting: Quoting;
  /** The character that ends the substitution; undefined for the command itself. */
  readonly close: string | undefined;
  /** Whether the current simple command has its program, so every later word is an argument. */
  hasProgram: boolean;
  /** Where the next word stands after `<` or `>`. */
  redirect: "in" | "out" | undefined;
  word: Word | undefined;
};

const openScope = (close: string | undefined): Scope => ({
  quoting: "none",
  close,
  hasProgram: false,
  redirect: undefined,
  word: undefined,
});

/** A variable set for one command, such as `LEVEL=2 check`: the word that starts with one is no program. */
const isAssignment = (word: Word) => /^[A-Za-z_]\w*\+?=/.test(word.before);

/** Words the shell reads before a program, and programs that start the one after them. */
const beforeProgram = new Set(
  "! { if then elif else do while until time exec command nohup env sudo".split(" "),
);

/** The word being read, started when there is none. */
const wordOf = (scope: Scope): Word => {
  scope.word ??= {
    before: "",
    readable: true,
    role:
      scope.redirect === "out"
        ? "output"
        : scope.redirect === "in" || scope.hasProgram === true
          ? "argument"
          : "program",
    placement: undefined,
  };
  return scope.word;
};

/** Adds text the shell takes as it is to the word being read. */
const addText = (scope: Scope, text: string) => {
  const word = wordOf(scope);
  if (word.placement === undefined) word.before += text;
  else if (word.placement.rest !== undefined) word.placement.rest += text;
};

/** Marks the word being read as one only the running shell knows, such as one with a variable. */
const addUnreadable = (scope: Scope) => {
  const word = wordOf(scope);
  word.readable = false;
  if (word.placement !== undefined) word.placement.rest = undefined;
};

const endWord = (scope: Scope) => {
  const { word } = scope;
  if (word === undefined) return;
  if (
    word.role === "program" &&
    isAssignment(word) === false &&
    (word.placement !== undefined || beforeProgram.has(word.before) === false)
  )
    scope.hasProgram = true;
  scope.redirect = undefined;
  scope.word = undefined;
};

const endCommand = (scope: Scope) => {
  endWord(scope);
  scope.hasProgram = false;
  scope.redirect = undefined;
};

/** Ends the word before `<` or `>`, unless it is the number of the file it redirects, as in `2>`. */
const endBeforeRedirect = (scope: Scope) => {
  if (scope.word?.placement === undefined && /^\d+$/.test(scope.word?.before ?? ""))
    scope.word = undefined;
  endWord(scope);
};

/** A quoted text with C escapes, such as `$'it\'s'`. */
const cText = /^\$'(?:[^'\\]|\\[^])*'/;

/** The start of a heredoc: whether it strips tabs, then the line that ends it, quoted or not. */
const heredocStart = /^<<(-?)[ \t]*(?:'([^'\n]+)'|"([^"\n]+)"|\\?([\w.-]+))/;

/** Where the command goes on after the body of a heredoc: `from` when no line ends it. */
const afterHeredoc = (command: string, from: number, [, tabs, ...ends]: ReadonlyArray<string>) => {
  const end = ends.find((text) => text !== undefined);
  const lines = command.slice(from).split("\n");
  const last = lines.findIndex((line) => (tabs === "-" ? line.replace(/^\t+/, "") : line) === end);
  return last === -1 ? from : from + lines.slice(0, last + 1).join("\n").length + 1;
};

/**
 * Reads a shell command for its placeholders: quotes, escapes, comments, substitutions, redirections
 * and the operators between commands, as `sh` and PowerShell share them. It passes over the body of
 * a heredoc and a text with C escapes, so a placeholder there is not filled in.
 */
const shellPlacements = (command: string, { escape }: ShellDialect): ReadonlyArray<Placement> => {
  const placements: Array<Placement> = [];
  const outer: Array<Scope> = [];
  /** The heredocs of the line being read, whose bodies start on the next one. */
  let heredocs: ReadonlyArray<ReadonlyArray<string>> = [];
  let scope = openScope(undefined);
  const enter = (close: string) => {
    outer.push(scope);
    scope = openScope(close);
  };
  const leave = () => {
    scope = outer.pop() ?? scope;
  };
  let at = 0;
  while (at < command.length) {
    const character = command.charAt(at);
    const next = command.charAt(at + 1);
    let read = 1;
    if (command.startsWith(hookFolderPlaceholder, at)) {
      const word = wordOf(scope);
      if (word.placement !== undefined) addUnreadable(scope);
      const placement: Placement = {
        at,
        quoting: scope.quoting,
        role: word.role === "program" && word.before !== "" ? "argument" : word.role,
        rest: word.readable === false || isAssignment(word) ? undefined : "",
      };
      word.placement = placement;
      placements.push(placement);
      read = hookFolderPlaceholder.length;
    } else if (scope.quoting === "single") {
      if (character === "'") scope.quoting = "none";
      else addText(scope, character);
    } else if (character === escape) {
      addText(scope, next);
      read = 2;
    } else if (character === '"') {
      wordOf(scope);
      scope.quoting = scope.quoting === "double" ? "none" : "double";
    } else if (character === "$") {
      addUnreadable(scope);
      const escaped = scope.quoting === "none" ? cText.exec(command.slice(at)) : null;
      if (escaped !== null) read = escaped[0].length;
      else if (next === "(") {
        enter(")");
        read = 2;
      }
    } else if (character === "`") {
      if (scope.close === "`") leave();
      else {
        addUnreadable(scope);
        enter("`");
      }
    } else if (scope.quoting === "double") addText(scope, character);
    else if (character === "'") {
      wordOf(scope);
      scope.quoting = "single";
    } else if (character === "#" && scope.word === undefined) {
      const end = command.indexOf("\n", at);
      read = end === -1 ? command.length - at : end - at;
    } else if (character === "(") {
      // What follows the `)` starts anew: the body of a function, or an operator.
      endCommand(scope);
      enter(")");
    } else if (character === ")") {
      if (scope.close === ")") leave();
      // The pattern of a `case` ends here, and its commands start.
      else endCommand(scope);
    } else if (character === "<" || character === ">") {
      endBeforeRedirect(scope);
      const heredoc = heredocStart.exec(command.slice(at));
      if (command.startsWith("<<<", at)) read = 3;
      else if (heredoc !== null) {
        heredocs = [...heredocs, heredoc];
        read = heredoc[0].length;
      }
      scope.redirect = character === ">" ? "out" : heredoc === null ? "in" : undefined;
    } else if (character === "&" && (command.charAt(at - 1) === ">" || next === ">"))
      // `>&2` and `&>file` are redirections: this `&` ends no command.
      endWord(scope);
    else if (/[;&|\n]/.test(character)) {
      endCommand(scope);
      if (character === "\n") {
        read = heredocs.reduce((from, start) => afterHeredoc(command, from, start), at + 1) - at;
        heredocs = [];
      }
    } else if (/\s/.test(character)) endWord(scope);
    else {
      addText(scope, character);
      // A glob or a brace list: only the running shell knows the path.
      if (/[*?[{]/.test(character)) addUnreadable(scope);
    }
    at += read;
  }
  return placements;
};

/** The placeholders of a text no shell reads, such as one argument of a handler with `args`. */
const plainPlacements = (text: string, role: PathRole): ReadonlyArray<Placement> => {
  const [before = "", ...rests] = text.split(hookFolderPlaceholder);
  return rests.map((rest, index) => ({
    at: [before, ...rests.slice(0, index)].join(hookFolderPlaceholder).length,
    quoting: "none",
    role: before === "" ? role : "argument",
    // The harness fills in its own placeholders, such as `${CLAUDE_PROJECT_DIR}`, when it runs.
    rest:
      rests.length > 1 || text.replace(hookFolderPlaceholder, "").includes("${") ? undefined : rest,
  }));
};

/** One field of a command handler that starts its program: its text, placeholders and quotes. */
type RunText = {
  readonly text: string;
  readonly placements: ReadonlyArray<Placement>;
  readonly quotes: ShellDialect["quotes"];
};

const asItIs = (path: string) => path;

/** A text no shell reads, with the role of a path that starts it. */
const plainText = (text: string, role: PathRole): RunText => ({
  text,
  placements: plainPlacements(text, role),
  quotes: { none: asItIs, single: asItIs, double: asItIs },
});

/** The text of a field with the hook folder at each of its placeholders, quoted for its reader. */
const filledText = ({ text, placements, quotes }: RunText, folder: string) =>
  placements.reduceRight(
    (filled, { at, quoting }) =>
      `${filled.slice(0, at)}${quotes[quoting](folder)}${filled.slice(at + hookFolderPlaceholder.length)}`,
    text,
  );

/**
 * The fields of a handler that Tack fills the hook folder in: the command a `command` handler runs in
 * a shell, or the program and each argument of one with `args`, which no shell reads. A handler of
 * another type starts no program from the source, so it has none.
 */
const runTexts = (
  handler: Schema.Json,
): { readonly command?: RunText; readonly args?: ReadonlyArray<RunText> } => {
  const { type, command, args, shell } = jsonRecordOf(handler) ?? {};
  if (type !== "command" || typeof command !== "string") return {};
  if (Array.isArray(args) === false) {
    const dialect = shell === "powershell" ? powerShell : posixShell;
    return {
      command: {
        text: command,
        placements: shellPlacements(command, dialect),
        quotes: dialect.quotes,
      },
    };
  }
  // A harness refuses arguments that are not all text, so Tack leaves them as they are.
  const texts = args.filter((arg) => typeof arg === "string");
  return {
    command: plainText(command, "program"),
    ...(texts.length === args.length
      ? { args: texts.map((arg) => plainText(arg, "argument")) }
      : {}),
  };
};

/** Every field of a handler that Tack fills the hook folder in. */
const runTextsOf = (handler: Schema.Json): ReadonlyArray<RunText> => {
  const { command, args = [] } = runTexts(handler);
  return command === undefined ? [] : [command, ...args];
};

/** A handler with its hook folder filled in, its keys in their order. */
const filledHandler = (handler: Schema.Json, folder: string): Schema.Json => {
  const fields = jsonRecordOf(handler);
  if (fields === undefined) return handler;
  const { command, args } = runTexts(handler);
  return {
    ...fields,
    ...(command === undefined ? {} : { command: filledText(command, folder) }),
    ...(args === undefined ? {} : { args: args.map((arg) => filledText(arg, folder)) }),
  };
};

type HookGroup = HookEvents[string][number];

const groupHandlers = (group: HookGroup): ReadonlyArray<Schema.Json> =>
  Array.isArray(group["hooks"]) ? group["hooks"] : [];

/**
 * A matcher group as a harness's settings file takes it: each {@link hookFolderPlaceholder} that
 * starts or feeds a program replaced by `folder`, quoted so that it stays one word where a shell
 * reads it. Every other byte stays as the hook has it.
 */
export const withHookFolder = (group: HookGroup, folder: string): HookGroup => ({
  ...group,
  ...(Array.isArray(group["hooks"])
    ? { hooks: groupHandlers(group).map((handler) => filledHandler(handler, folder)) }
    : {}),
});

const allGroups = (events: HookEvents) => Object.values(events).flat();

const allPlacements = (events: HookEvents): ReadonlyArray<Placement> =>
  allGroups(events)
    .flatMap(groupHandlers)
    .flatMap(runTextsOf)
    .flatMap(({ placements }) => placements);

/** Whether a hook names its hook folder, so what Tack writes for it holds a path of this machine. */
export const namesHookFolder = (events: HookEvents) => allPlacements(events).length > 0;

/** One path a hook's commands name in its hook folder. */
export type HookFolderPath = {
  /** What follows the hook folder, from its slash: `/check.sh`. */
  readonly rest: string;
  /** Whether a command starts it as a program, so it must be executable. */
  readonly starts: boolean;
};

/**
 * Each path below its hook folder that a hook's commands start or read, once, in the order they name
 * them. A path that only the running shell knows, such as one with a variable or a glob, is left
 * out, and so is one a command writes its output to.
 */
export const hookFolderPaths = (events: HookEvents): ReadonlyArray<HookFolderPath> => {
  const named = allPlacements(events).flatMap(({ rest, role }) =>
    role === "output" || rest === undefined || /^(?:\/+\.{0,2})*$/.test(rest)
      ? []
      : [{ rest, starts: role === "program" }],
  );
  return [...new Set(named.map(({ rest }) => rest))].map((rest) => ({
    rest,
    starts: named.some((path) => path.rest === rest && path.starts),
  }));
};

/** A `TACK_` variable in a text, with or without braces. */
const tackVariable = /\$(?:\{TACK_\w*[^}"]*\}?|TACK_\w*)/g;

/**
 * Each `TACK_` placeholder of a hook that Tack does not fill in, once: one of another name or
 * spelling, and the hook folder's own in a field that starts no program, such as a prompt.
 */
export const unfilledPlaceholders = (events: HookEvents): ReadonlyArray<string> => [
  ...new Set(
    allGroups(events).flatMap(
      (group) => JSON.stringify(withHookFolder(group, "/")).match(tackVariable) ?? [],
    ),
  ),
];
