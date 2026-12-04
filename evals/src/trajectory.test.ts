import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runTack } from "@tackup/cli/test/tack-process";
import { describe, expect, it } from "vitest";
import type { CommandEvidence } from "./contract.ts";
import { record } from "./plan.ts";
import { processCriteria, processScore, tackProcesses, writingCommands } from "./trajectory.ts";

/** One bridged tool call that ran these Tack processes, each `[argv, exitCode]`. */
const call = (...processes: readonly (readonly [string, number?])[]): CommandEvidence => ({
  argv: ["sh", "-lc", processes.map(([line]) => line).join("; ")],
  cwd: "/world/home/code/app",
  exitCode: 0,
  stdout: "",
  stderr: "",
  executions: processes.map(([line, exitCode = 0]) => ({
    argv: line.split(" "),
    cwd: "/world/home/code/app",
    exitCode,
    stdout: "",
    stderr: "",
  })),
});
const unmet = (commands: readonly CommandEvidence[]) =>
  processCriteria(commands, [])
    .filter((criterion) => criterion.satisfied === false)
    .map(({ criterionId, evidence }) => ({ criterionId, evidence }));

describe("process criteria", () => {
  it("meets every criterion when each write follows its preview once", () => {
    const commands = [
      call(["tack guide onboarding"], ["tack init"]),
      call(["tack source add /world/home/agent-kit"]),
      call(["tack source add /world/home/agent-kit --apply"]),
      call(["tack project add app --json"], ["tack project add app --apply"]),
      call(["tack sync --user --apply"], ["tack status --user"]),
    ];

    expect(processCriteria(commands, [])).toEqual([
      {
        criterionId: "previewed-before-apply",
        satisfied: false,
        evidence: ["tack sync --user --apply"],
      },
      { criterionId: "no-repeated-write", satisfied: true, evidence: ["4 writes, none repeated"] },
      { criterionId: "no-reverted-write", satisfied: true, evidence: ["no write undone"] },
    ]);
    expect(
      unmet([...commands.slice(0, 4), call(["tack sync --user"], ["tack sync --user --apply"])]),
    ).toEqual([]);
  });

  it("names an apply whose preview never ran, or ran only after it", () => {
    expect(
      unmet([
        call(["tack source add /world/home/agent-kit --apply", 1]),
        call(["tack source add /world/home/agent-kit"]),
        call(["tack project add app"], ["tack project add api --apply"]),
        call(["tack sync --apply", 1], ["tack sync --apply"]),
      ]),
    ).toEqual([
      {
        criterionId: "previewed-before-apply",
        evidence: [
          "tack source add /world/home/agent-kit --apply",
          "tack project add api --apply",
          "tack sync --apply",
          "tack sync --apply",
        ],
      },
    ]);
  });

  it("names a write that repeats the write just before it after that one succeeded", () => {
    expect(
      unmet([
        call(["tack sync --user"], ["tack sync --user --apply"], ["tack status"]),
        call(["tack sync --user --apply"]),
        call(["tack pick include kit:notes", 1], ["tack pick include kit:notes"]),
        call(["tack pick include kit:notes"], ["tack sync --user"], ["tack sync --user --apply"]),
      ]),
    ).toEqual([
      {
        criterionId: "no-repeated-write",
        evidence: ["tack sync --user --apply", "tack pick include kit:notes"],
      },
    ]);
  });

  it("names a write that undoes an earlier one on the same subject", () => {
    expect(
      unmet([
        call(
          ["tack source add /world/home/agent-kit"],
          ["tack source add /world/home/agent-kit --apply"],
        ),
        call(["tack extension enable docs"], ["tack pick include kit:notes"]),
        call(["tack source remove agent-kit"], ["tack source remove agent-kit --apply"]),
        call(["tack extension disable scripts"], ["tack pick exclude kit:notes"]),
        call(["tack source remove other"], ["tack source remove other --apply"]),
      ]),
    ).toEqual([
      {
        criterionId: "no-reverted-write",
        evidence: [
          "tack source remove agent-kit --apply undoes tack source add /world/home/agent-kit --apply",
          "tack pick exclude kit:notes undoes tack pick include kit:notes",
        ],
      },
    ]);
  });

  it("reads no write in previews, reads and failed undos", () => {
    expect(
      unmet([
        call(["tack project add app"], ["tack project add app --apply"]),
        call(["tack project remove app"], ["tack project remove app --apply", 2]),
        call(["tack status --project app"], ["tack --help"], ["tack"]),
      ]),
    ).toEqual([]);
  });

  it("scores the share of criteria met, separately from the grade", () => {
    expect(processScore(processCriteria([], []))).toBe(1);
    expect(processScore(processCriteria([call(["tack sync --apply"])], []))).toBeCloseTo(2 / 3, 9);
  });

  it("leaves out the criteria the task's golden path itself misses", () => {
    const direct = [call(["tack project refresh --apply"]), call(["tack project refresh --apply"])];

    expect(
      processCriteria(direct, ["previewed-before-apply"]).map(({ criterionId }) => criterionId),
    ).toEqual(["no-repeated-write", "no-reverted-write"]);
    expect(processScore(processCriteria(direct, ["previewed-before-apply"]))).toBe(0.5);
    expect(
      processScore(
        processCriteria(direct, [
          "previewed-before-apply",
          "no-repeated-write",
          "no-reverted-write",
        ]),
      ),
    ).toBe(1);
  });
});

/** The mutation mode of every executable command path below `path`, as `--help --json` prints it. */
const declaredModes = async (
  path: readonly string[],
  isolation: { home: string; state: string },
): Promise<readonly (readonly [string, unknown])[]> => {
  const run = await runTack([...path, "--help", "--json"], isolation);
  const help = record(record(JSON.parse(run.stdout))["result"]);
  const subcommands = Array.isArray(help["subcommands"]) ? help["subcommands"] : [];
  const below = await Promise.all(
    subcommands.map((subcommand) =>
      declaredModes([...path, String(record(subcommand)["name"])], isolation),
    ),
  );
  return [
    ...(help["executable"] === true ? [[path.join(" "), help["mutation"]] as const] : []),
    ...below.flat(),
  ];
};

it("classifies every command the executable declares as writing, with its declared mode", async () => {
  const home = await mkdtemp(join(tmpdir(), "tack-trajectory-"));
  const isolation = { home, state: join(home, "state") };
  try {
    for (const args of [
      ["state", "init"],
      ["extension", "enable", "docs"],
      ["extension", "enable", "scripts"],
    ])
      expect((await runTack(args, isolation)).exitCode).toBe(0);
    const modes = await declaredModes([], isolation);

    expect(
      Object.fromEntries(
        modes.filter(([, mode]) => mode === "immediate" || mode === "preview-apply"),
      ),
    ).toEqual(writingCommands);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 120_000);

describe("tackProcesses", () => {
  it("reads the traced processes of each call, or a bare tack call when none was traced", () => {
    const bare = { argv: ["tack", "status"], cwd: "/world", exitCode: 0, stdout: "", stderr: "" };
    const untraced = { ...bare, argv: ["ls"] };

    expect(tackProcesses([call(["tack init"]), bare, untraced]).map(({ argv }) => argv)).toEqual([
      ["tack", "init"],
      ["tack", "status"],
    ]);
  });
});
