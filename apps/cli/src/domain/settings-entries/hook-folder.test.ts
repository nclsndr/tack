import { describe, expect, it } from "@effect/vitest";
import type { Schema } from "effect";
import {
  hookFolderPaths,
  namesHookFolder,
  unfilledPlaceholders,
  withHookFolder,
} from "./hook-folder.ts";

const plain = "/Users/ada/team/hooks";
const spaced = `/Users/ada/it's $my "team"/hooks`;

/** A matcher group of one command handler, with the handler's other keys. */
const group = (command: string, fields: Readonly<Record<string, Schema.Json>> = {}) => ({
  hooks: [{ type: "command", command, ...fields }],
});
/** A hook that runs one command, with the handler's other keys. */
const runs = (command: string, fields: Readonly<Record<string, Schema.Json>> = {}) => ({
  Stop: [group(command, fields)] as const,
});

describe("filling the hook folder in", () => {
  it.each([
    ["nothing around it", "${TACK_HOOK_DIR}/a.sh -v", `${plain}/a.sh -v`],
    ["double quotes", '"${TACK_HOOK_DIR}/a.sh"', `"${plain}/a.sh"`],
    ["single quotes", "bash -c '${TACK_HOOK_DIR}/a.sh'", `bash -c '${plain}/a.sh'`],
    ["several", "${TACK_HOOK_DIR}/a && ${TACK_HOOK_DIR}/b", `${plain}/a && ${plain}/b`],
  ])("writes a path no shell splits as it is, with %s", (_case, command, expected) => {
    expect(withHookFolder(group(command), plain)).toEqual(group(expected));
  });

  it.each([
    ["nothing around it", "${TACK_HOOK_DIR}/a.sh", `'/Users/ada/it'\\''s $my "team"/hooks'/a.sh`],
    ["double quotes", '"${TACK_HOOK_DIR}/a.sh"', `"/Users/ada/it's \\$my \\"team\\"/hooks/a.sh"`],
    [
      "single quotes",
      "sh -c '${TACK_HOOK_DIR}/a.sh'",
      `sh -c '/Users/ada/it'\\''s $my "team"/hooks/a.sh'`,
    ],
    [
      "a substitution inside double quotes",
      'echo "$(${TACK_HOOK_DIR}/a.sh)"',
      `echo "$('/Users/ada/it'\\''s $my "team"/hooks'/a.sh)"`,
    ],
    [
      "a text with C escapes before it",
      "echo $'it\\'s'; ${TACK_HOOK_DIR}/a.sh",
      `echo $'it\\'s'; '/Users/ada/it'\\''s $my "team"/hooks'/a.sh`,
    ],
    [
      "heredocs before it",
      "cat <<'A B' - <<-END\ndon't\nA B\n\t\"\n\tEND\n${TACK_HOOK_DIR}/a.sh",
      `cat <<'A B' - <<-END\ndon't\nA B\n\t"\n\tEND\n'/Users/ada/it'\\''s $my "team"/hooks'/a.sh`,
    ],
    [
      "a here-string and a shift before it",
      "cat <<<x; echo $((1<<2))\n${TACK_HOOK_DIR}/a.sh",
      `cat <<<x; echo $((1<<2))\n'/Users/ada/it'\\''s $my "team"/hooks'/a.sh`,
    ],
  ])("quotes a path a shell would split, with %s", (_case, command, expected) => {
    expect(withHookFolder(group(command), spaced)).toEqual(group(expected));
  });

  it.each([
    [
      "nothing around it",
      "& ${TACK_HOOK_DIR}/a.ps1",
      '& /Users/ada/it`\'s` `$my` `"team`"/hooks/a.ps1',
    ],
    [
      "double quotes",
      '& "${TACK_HOOK_DIR}/a.ps1"',
      '& "/Users/ada/it\'s `$my `"team`"/hooks/a.ps1"',
    ],
    ["single quotes", "& '${TACK_HOOK_DIR}/a.ps1'", `& '/Users/ada/it''s $my "team"/hooks/a.ps1'`],
  ])("quotes a path for PowerShell, with %s", (_case, command, expected) => {
    const shell = { shell: "powershell" };
    expect(withHookFolder(group(command, shell), spaced)).toEqual(group(expected, shell));
  });

  it("writes the path as it is where args start the program without a shell", () => {
    expect(
      withHookFolder(
        group("${TACK_HOOK_DIR}/a.sh", { args: ["--in", "${TACK_HOOK_DIR}:${TACK_HOOK_DIR}/b"] }),
        spaced,
      ),
    ).toEqual(group(`${spaced}/a.sh`, { args: ["--in", `${spaced}:${spaced}/b`] }));
  });

  it.each([
    group("tack-review --all   # ${TACK_OTHER}"),
    group("echo \\${TACK_HOOK_DIR}"),
    group("echo $TACK_HOOK_DIR"),
    group("cat <<END\n${TACK_HOOK_DIR}/a\nEND"),
    group("echo $'${TACK_HOOK_DIR}/a'"),
    group("lint", { args: ["--fix", 3] }),
    { matcher: "Edit", hooks: [{ timeout: 5, type: "prompt", prompt: "Read ${TACK_HOOK_DIR}" }] },
    { hooks: ["say"] },
    { matcher: "Edit" },
  ])("keeps every byte of a group with nothing to fill in: %j", (unchanged) => {
    expect(JSON.stringify(withHookFolder(unchanged, spaced))).toBe(JSON.stringify(unchanged));
  });

  it("keeps the order of a handler's keys", () => {
    const handler = { timeout: 5, command: "${TACK_HOOK_DIR}/a", type: "command", async: true };
    expect(JSON.stringify(withHookFolder({ hooks: [handler], matcher: "Edit" }, "/h"))).toBe(
      '{"hooks":[{"timeout":5,"command":"/h/a","type":"command","async":true}],"matcher":"Edit"}',
    );
  });
});

describe("the paths a hook names in its folder", () => {
  it.each([
    ["starts a program", "${TACK_HOOK_DIR}/a.sh --fix", [["/a.sh", true]]],
    ["starts a quoted program", `"\${TACK_HOOK_DIR}"'/my a.sh'`, [["/my a.sh", true]]],
    ["starts one after an escaped space", "${TACK_HOOK_DIR}/my\\ a.sh", [["/my a.sh", true]]],
    ["reads a script with its interpreter", "bash ${TACK_HOOK_DIR}/a.sh", [["/a.sh", false]]],
    ["reads an option's value", "lint --config=${TACK_HOOK_DIR}/c.json", [["/c.json", false]]],
    ["reads its input", "lint < ${TACK_HOOK_DIR}/in", [["/in", false]]],
    ["starts one after a variable", "LEVEL=2 ${TACK_HOOK_DIR}/a.sh", [["/a.sh", true]]],
    ["starts one after an operator", "cd /tmp && ${TACK_HOOK_DIR}/a", [["/a", true]]],
    ["starts one after a redirection", "cd / 2>&1; ${TACK_HOOK_DIR}/a &>log", [["/a", true]]],
    ["starts one in a subshell", "(cd / | cat) && ${TACK_HOOK_DIR}/a", [["/a", true]]],
    ["starts one in a substitution", 'echo "$(${TACK_HOOK_DIR}/a) b"', [["/a", true]]],
    ["starts one in backquotes", "echo `${TACK_HOOK_DIR}/a`", [["/a", true]]],
    ["starts one after a comment", "# don't stop\n${TACK_HOOK_DIR}/a", [["/a", true]]],
    ["names one twice", "test -x ${TACK_HOOK_DIR}/a && ${TACK_HOOK_DIR}/a", [["/a", true]]],
    ["writes its output there", "lint > ${TACK_HOOK_DIR}/log", []],
    ["names the folder alone", "cd ${TACK_HOOK_DIR} && ls ${TACK_HOOK_DIR}/", []],
    ["names a path with a variable", "${TACK_HOOK_DIR}/$NAME.sh", []],
    ["names a path after a variable", "ls $PRE${TACK_HOOK_DIR}/a", []],
    ["names a path with a glob", "cat ${TACK_HOOK_DIR}/*.txt", []],
    ["sets a variable", "PATH=${TACK_HOOK_DIR}/bin:/bin lint", []],
    ["joins two folders", "lint ${TACK_HOOK_DIR}:${TACK_HOOK_DIR}/b", []],
    ["is commented out", "lint # ${TACK_HOOK_DIR}/a", []],
    ["names the folder above", "cd ${TACK_HOOK_DIR}/.. && ls ${TACK_HOOK_DIR}/../../", []],
    ["reads one with a program's option", "command -v ${TACK_HOOK_DIR}/a", [["/a", false]]],
  ])("a command that %s", (_case, command, expected) => {
    expect(hookFolderPaths(runs(command)).map(({ rest, starts }) => [rest, starts])).toEqual(
      expected,
    );
  });

  it.each([
    "env A=1 ${TACK_HOOK_DIR}/a",
    "exec ${TACK_HOOK_DIR}/a",
    "nohup ${TACK_HOOK_DIR}/a &",
    "! ${TACK_HOOK_DIR}/a",
    "{ ${TACK_HOOK_DIR}/a; }",
    "if ${TACK_HOOK_DIR}/a; then ls; fi",
    "if ls; then ${TACK_HOOK_DIR}/a; fi",
    "while ls; do ${TACK_HOOK_DIR}/a; done",
    "case $1 in x) ${TACK_HOOK_DIR}/a;; esac",
    "check() { ${TACK_HOOK_DIR}/a; }; check",
    "2>/dev/null ${TACK_HOOK_DIR}/a",
  ])("a command that starts its program after other words: %s", (command) => {
    expect(hookFolderPaths(runs(command))).toEqual([{ rest: "/a", starts: true }]);
  });

  it.each([
    [
      "${TACK_HOOK_DIR}/a.sh",
      ["x ${TACK_HOOK_DIR}/b", "${TACK_HOOK_DIR}/c"],
      ["/a.sh", "/b", "/c"],
    ],
    ["node", ["${TACK_HOOK_DIR}/a.js", "${CLAUDE_PROJECT_DIR}${TACK_HOOK_DIR}/b"], ["/a.js"]],
    ["node", ["${TACK_HOOK_DIR}:${TACK_HOOK_DIR}/b"], []],
  ])("without a shell, %s with args %j", (command, args, expected) => {
    const paths = hookFolderPaths(runs(command, { args }));
    expect(paths.map(({ rest }) => rest)).toEqual(expected);
    expect(paths.filter(({ starts }) => starts).map(({ rest }) => rest)).toEqual(
      expected.filter((rest) => rest === "/a.sh"),
    );
  });

  it.each([
    ["cd ${TACK_HOOK_DIR}", true],
    ["tack-review", false],
    ["echo $TACK_HOOK_DIR", false],
  ])("says whether %s names the folder", (command, expected) => {
    expect(namesHookFolder(runs(command))).toBe(expected);
  });
});

describe("placeholders Tack does not fill in", () => {
  it.each([
    ["the one it fills in", runs("${TACK_HOOK_DIR}/a.sh ${HOME}"), []],
    [
      "other names and spellings, once each",
      runs("${TACK_HOOKS}/a; $TACK_HOOK_DIR/b; ${TACK_HOOK_DIR:-/x}/c; $TACK_HOOK_DIR"),
      ["${TACK_HOOKS}", "$TACK_HOOK_DIR", "${TACK_HOOK_DIR:-/x}"],
    ],
    [
      "its own in a field that starts no program",
      runs("a", { statusMessage: "In ${TACK_HOOK_DIR}" }),
      ["${TACK_HOOK_DIR}"],
    ],
  ] as const)("finds %s", (_case, events, expected) => {
    expect(unfilledPlaceholders(events)).toEqual(expected);
  });
});
