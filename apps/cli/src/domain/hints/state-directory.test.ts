import { expect, it } from "@effect/vitest";
import { lineWithStateDirectory, withStateDirectory } from "./state-directory.ts";

it.each([
  {
    case: "right after tack",
    argv: ["tack", "sync", "--all"],
    carried: ["tack", "--state-dir", "/state", "sync", "--all"],
  },
  {
    case: "before the words of a script, which hold a --state-dir of their own",
    argv: ["tack", "script", "run", "report", "--", "--state-dir", "/other"],
    carried: [
      ...["tack", "--state-dir", "/state", "script", "run", "report"],
      ...["--", "--state-dir", "/other"],
    ],
  },
  {
    case: "nowhere when the command names a directory",
    argv: ["tack", "--state-dir=/other", "state", "init"],
    carried: ["tack", "--state-dir=/other", "state", "init"],
  },
  {
    case: "nowhere in tack upgrade, which reads no state",
    argv: ["tack", "upgrade"],
    carried: ["tack", "upgrade"],
  },
  {
    case: "nowhere in a command of another program",
    argv: ["npm", "install", "--global", "@tackup/cli"],
    carried: ["npm", "install", "--global", "@tackup/cli"],
  },
])("puts the chosen state directory $case", ({ argv, carried }) => {
  expect(withStateDirectory(argv, "/state")).toEqual(carried);
  expect(withStateDirectory(argv, undefined)).toEqual(argv);
});

it("quotes the directory in a line, and keeps the quotes the line has", () => {
  expect(lineWithStateDirectory("tack source add '/my team' --apply", "/my state")).toBe(
    "tack --state-dir '/my state' source add '/my team' --apply",
  );
});
