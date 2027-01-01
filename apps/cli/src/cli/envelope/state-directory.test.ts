import { expect, it } from "@effect/vitest";
import { createPublicEnvelope, type PublicOutcome } from "./public-outcome.ts";
import { envelopeWithStateDirectory, textWithStateDirectory } from "./state-directory.ts";

it.each([
  {
    case: "a quoted command, up to its placeholders",
    text: "Register one with `tack source add <path>`.",
    carried: "Register one with `tack --state-dir /state source add <path>`.",
  },
  {
    case: "a command that no quotes mark",
    text: "Run tack source check /team to see why; tack guide tack-yaml lists every key.",
    carried:
      "Run tack --state-dir /state source check /team to see why; tack --state-dir /state guide tack-yaml lists every key.",
  },
  {
    case: "no command that names a directory already",
    text: "Run `tack --state-dir /other state init`, or `tack sync --state-dir /other`.",
    carried: "Run `tack --state-dir /other state init`, or `tack sync --state-dir /other`.",
  },
  {
    case: "no command that reads no state",
    text: "Run `tack upgrade`. tack upgrade names the command.",
    carried: "Run `tack upgrade`. tack upgrade names the command.",
  },
  {
    case: "no command that a sentence or a quoted word only names",
    text: 'tack docs serve belongs to the docs extension. No docs icon matches "tack sync".',
    carried: 'tack docs serve belongs to the docs extension. No docs icon matches "tack sync".',
  },
  {
    case: "nothing that is no command",
    text: "No tack on PATH; /src/tack docs, tack.yaml and a newer tack version stay.",
    carried: "No tack on PATH; /src/tack docs, tack.yaml and a newer tack version stay.",
  },
])("names the chosen state directory in a text: $case", ({ text, carried }) => {
  expect(textWithStateDirectory(text, "/state")).toBe(carried);
  expect(textWithStateDirectory(text, undefined)).toBe(text);
});

const sync = ["tack", "sync"];
const syncThere = ["tack", "--state-dir", "/state", "sync"];

const carriedBy = (command: string, outcome: Omit<PublicOutcome, "classification">) =>
  envelopeWithStateDirectory(
    createPublicEnvelope(command, { classification: "partial", ...outcome }),
    "/state",
  );

it("names it in every message, remedy and next of an envelope, and in no other field", () => {
  expect(
    carriedBy("import check", {
      diagnostics: [
        {
          code: "stale",
          severity: "warning",
          message: "Run `tack sync`.",
          details: { next: sync, subject: "tack sync" },
        },
      ],
      result: {
        entries: [{ next: [sync, ["npm", "install"]], upstream: { message: "Run tack sync." } }],
        setup: { next: "tack sync" },
        findings: [{ message: "Gone.", remedy: "Run tack sync.", description: "`tack sync`" }],
      },
    }),
  ).toMatchObject({
    diagnostics: [
      {
        message: "Run `tack --state-dir /state sync`.",
        details: { next: syncThere, subject: "tack sync" },
      },
    ],
    result: {
      entries: [
        {
          next: [syncThere, ["npm", "install"]],
          upstream: { message: "Run tack --state-dir /state sync." },
        },
      ],
      setup: { next: "tack --state-dir /state sync" },
      findings: [
        {
          message: "Gone.",
          remedy: "Run tack --state-dir /state sync.",
          description: "`tack sync`",
        },
      ],
    },
  });
});

it("leaves the texts of a script as the script wrote them", () => {
  const value = { message: "Run tack sync.", next: sync };
  const thrown = { code: "expected_failure", stage: "execution", message: "Run tack sync." };
  const logs = [{ message: "Run tack sync." }];
  const run = {
    diagnostics: [
      {
        code: thrown.code,
        severity: "error" as const,
        message: thrown.message,
        details: { stage: thrown.stage, outcome: value },
      },
    ],
    result: { core: value, logs, originalInput: value, diagnostics: value, outcome: thrown },
  };
  expect(carriedBy("script run", run)).toMatchObject(run);
});

it("leaves the texts a source or a review holds as their author wrote them", () => {
  const authored = { message: "Run `tack sync`.", next: "tack sync" };
  const result = {
    resources: [{ frontmatter: authored, hooks: { Stop: [authored] } }],
    comments: [{ figure: { state: authored } }],
  };
  expect(carriedBy("catalog", { diagnostics: [], result })).toMatchObject({ result });
});

it("says the same of a script it could not find in the diagnostic as in the result", () => {
  const outcome = {
    code: "project_not_found",
    stage: "resolution",
    message: "Run `tack project`.",
  };
  const message = "Run `tack --state-dir /state project`.";
  expect(
    carriedBy("script run", {
      diagnostics: [
        {
          code: outcome.code,
          severity: "error",
          message: outcome.message,
          details: { stage: outcome.stage },
        },
      ],
      result: { outcome },
    }),
  ).toMatchObject({ diagnostics: [{ message }], result: { outcome: { message } } });
});
