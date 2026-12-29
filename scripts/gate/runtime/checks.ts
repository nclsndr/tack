import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkout } from "../../shared/checkout.ts";
import { record } from "../../shared/json.ts";
import { typedFaultLine } from "./fixture.ts";
import { readerServesPage } from "./reader.ts";
import type { CheckRecorder } from "./report.ts";
import type { RuntimeGateSettings } from "./settings.ts";
import type { GateWorld, Tack } from "./world.ts";

/** What every check reads: the settings, the directories and the command under test. */
export type GateContext = {
  readonly settings: RuntimeGateSettings;
  readonly world: GateWorld;
  readonly tack: Tack;
  readonly check: CheckRecorder["check"];
};

const stateFixtures = join(checkout, "apps/cli/src/domain/state/fixtures/format-1");

/** The command starts, ignores its caller's directory and lists the catalog. */
const startChecks = async ({ settings, world, tack: { run, succeed }, check }: GateContext) => {
  const { scratch } = world;
  await check("version", () => {
    const stamp = record(succeed(["--version"])["result"])["stamp"];
    const expected = settings.stamp;
    if (expected !== undefined && stamp !== expected)
      throw new Error(`tack --version reports ${String(stamp)}, not ${expected}.`);
    return { stamp };
  });
  if (settings.packageRun === true)
    // A new build must read the state files that earlier builds wrote, and leave them as they were.
    await check("state-compatibility", () => {
      for (const name of ["empty.state", "full.state"]) {
        const directory = join(scratch, "state-compatibility", name);
        const bytes = readFileSync(join(stateFixtures, name));
        mkdirSync(directory, { recursive: true });
        writeFileSync(join(directory, "state.json"), bytes);
        const envelope = run(["--state-dir", directory, "status", "--all"]);
        if (envelope["result"] === null || envelope["result"] === undefined)
          throw new Error(`Cannot read ${name}: ${JSON.stringify(envelope["diagnostics"])}`);
        if (readFileSync(join(directory, "state.json")).equals(bytes) === false)
          throw new Error(`Reading ${name} changed it.`);
      }
    });
  await check("init", () => {
    succeed(["state", "init"]);
  });
  await check("caller-configuration", () => {
    if (existsSync(join(scratch, "poisoned/state.json")) || existsSync(join(scratch, "preloaded")))
      throw new Error("The caller's directory configured Tack.");
  });
  await check("catalog", () => {
    const resources = JSON.stringify(record(succeed(["catalog"])["result"])["resources"]);
    for (const skill of ["use-tack", "manage-tack-sources"])
      if (resources.includes(`"name":"${skill}"`) === false)
        throw new Error(`No built-in ${skill}.`);
  });
};

/** Built-in skills reach the user, from copies that a later sync prunes. */
const userChecks = async ({ settings, world, tack: { succeed }, check }: GateContext) => {
  const { home } = world;
  await check("reconcile-user", () => {
    succeed(["adapter", "enable", "claude", "--apply"]);
    succeed(["sync", "--user", "--apply"]);
    for (const skill of ["use-tack", "manage-tack-sources"]) {
      const file = join(home, ".claude/skills", skill, "SKILL.md");
      if (
        existsSync(file) === false ||
        readFileSync(file, "utf8").includes(`name: ${skill}`) === false
      )
        throw new Error(`The delivered ${skill} link has no readable SKILL.md.`);
    }
    const target = realpathSync(join(home, ".claude/skills/use-tack"));
    // A package copies its built-ins out of the package manager's tree, into ~/.tack/builtins/<stamp>.
    if (settings.packageRun === true && target.startsWith(join(home, ".tack/builtins/")) === false)
      throw new Error(`The built-in skills link into ${target}, not ~/.tack/builtins.`);
    return { useTack: target };
  });
  if (settings.packageRun === true)
    await check("builtins-prune", () => {
      // Copies left by other versions: an old one, an old one a link still uses, a newer previous one.
      const builtins = join(home, ".tack/builtins");
      const copy = (version: string, seconds: number) => {
        mkdirSync(join(builtins, version, "skills/probe"), { recursive: true });
        writeFileSync(join(builtins, version, ".tack-complete"), "");
        utimesSync(join(builtins, version, ".tack-complete"), seconds, seconds);
      };
      copy("0.0.1+gold", 1000);
      copy("0.0.2+glinked", 2000);
      copy("0.0.3+gprevious", 3000);
      mkdirSync(join(home, ".agents/skills"), { recursive: true });
      symlinkSync(
        join(builtins, "0.0.2+glinked/skills/probe"),
        join(home, ".agents/skills/linked-probe"),
      );
      succeed(["sync", "--user", "--apply"]);
      const left = readdirSync(builtins).toSorted();
      if (
        left.includes("0.0.1+gold") ||
        ["0.0.2+glinked", "0.0.3+gprevious"].some((version) => left.includes(version) === false)
      )
        throw new Error(`Unexpected built-ins copies after sync: ${left.join(", ")}`);
      return left;
    });
  await check("builtins-dir", () => {
    // An edited copy under TACK_BUILTINS_DIR is what Tack prints, links and prunes around.
    const root = join(world.scratch, "configured-builtins");
    const env = { TACK_BUILTINS_DIR: root };
    const stamp = String(record(succeed(["--version"], { env })["result"])["stamp"]);
    succeed(["guide"], { env });
    const guide = join(root, stamp, "skills/use-tack/references/day-two.md");
    writeFileSync(guide, `${readFileSync(guide, "utf8")}\nEdited for the gate.\n`);
    for (const [version, seconds] of [
      ["0.0.1+gold", 1000],
      ["0.0.2+gprevious", 2000],
    ] as const) {
      mkdirSync(join(root, version));
      writeFileSync(join(root, version, ".tack-complete"), "");
      utimesSync(join(root, version, ".tack-complete"), seconds, seconds);
    }
    const printed = JSON.stringify(succeed(["guide", "day-two"], { env })["result"]);
    if (printed.includes("Edited for the gate.") === false)
      throw new Error("tack guide does not print the copy under TACK_BUILTINS_DIR.");
    succeed(["sync", "--user", "--apply"], { env });
    const target = realpathSync(join(home, ".claude/skills/use-tack"));
    if (target !== join(root, stamp, "skills/use-tack"))
      throw new Error(`The built-in skills link into ${target}, not TACK_BUILTINS_DIR.`);
    const left = readdirSync(root).toSorted();
    if (left.join() !== ["0.0.2+gprevious", stamp].toSorted().join())
      throw new Error(`Unexpected configured copies after sync: ${left.join(", ")}`);
    // The next checks run without the setting, from the links it had.
    succeed(["sync", "--user", "--apply"]);
    return left;
  });
};

/** Scripts run, with the script API and its editor types. */
const scriptChecks = async ({ settings, world, tack: { run, succeed }, check }: GateContext) => {
  const { source, plain, project } = world;
  await check("source-add", () => {
    succeed(["source", "add", source, "--apply"]);
    succeed(["project", "add", "gate", "--apply"], { cwd: project });
  });
  await check("script-run", () => {
    succeed(["extension", "enable", "scripts"]);
    const output = JSON.stringify(succeed(["script", "run", "gate", "--user", "--input", "{}"]));
    const ran = /worker-ran:(node|bun)/.exec(output)?.[1];
    if (ran === undefined) throw new Error(`The script produced no output: ${output}`);
    const expected = settings.runtime;
    if (expected !== undefined && ran !== expected)
      throw new Error(`The worker ran under ${ran}, not ${expected}.`);
    return `worker-ran:${ran}`;
  });
  await check("script-shell", () => {
    const output = JSON.stringify(succeed(["script", "run", "shell", "--user", "--input", "{}"]));
    if (output.includes("shell-ran") === false) throw new Error(`No Shell output: ${output}`);
  });
  await check("script-uncaught", () =>
    // A worker that hangs on its way out reaches the timeout instead of these outcomes.
    [
      ["floating", "executed_defect", "floating-ran"],
      ["exits", "executed_defect", "exit code 4"],
    ].map(([script = "", code, message = ""]) => {
      const envelope = run(["script", "run", script, "--user", "--timeout", "30"]);
      const [diagnostic] = Array.isArray(envelope["diagnostics"]) ? envelope["diagnostics"] : [];
      const reported = record(diagnostic);
      if (reported["code"] !== code || String(reported["message"]).includes(message) === false)
        throw new Error(`${script} did not end as ${code}: ${JSON.stringify(envelope)}`);
      return `${script}:${code}`;
    }),
  );
  await check("script-columns", () => {
    // Node runs compiled JavaScript, where the types before the fault are gone; the reported column
    // must still fall inside the expression that throws, as the author wrote it.
    const envelope = run(["script", "run", "typed-fault", "--user", "--timeout", "30"]);
    const result = record(envelope["result"]);
    const error = record(record(record(result["outcome"])["details"])["error"]);
    const location = record(error["location"]);
    const first = typedFaultLine.indexOf("manifest.owners") + 1;
    const last = typedFaultLine.indexOf("((owner") + 1;
    const column = Number(location["column"]);
    if (location["line"] !== 4 || column < first || column > last)
      throw new Error(
        `typed-fault is placed at ${String(location["line"])}:${column}, not in columns ${first}-${last} of line 4: ${JSON.stringify(envelope)}`,
      );
    return `typed-fault:4:${column}`;
  });
  await check("script-load", () =>
    [
      ["syntax", "module_load_failed", "scripts/syntax.ts:2:24: "],
      [
        "missing-file",
        "module_load_failed",
        "scripts/missing-file.ts:2:24: Cannot find './lib/missing-helper'",
      ],
      [
        "missing-package",
        "dependency_unavailable",
        "scripts/missing-package.ts:2:17: The package 'gate-missing-package'",
      ],
    ].map(([script = "", code, message = ""]) => {
      const envelope = run(["script", "run", script, "--user", "--timeout", "30"]);
      const [diagnostic] = Array.isArray(envelope["diagnostics"]) ? envelope["diagnostics"] : [];
      const reported = record(diagnostic);
      if (reported["code"] !== code || String(reported["message"]).startsWith(message) === false)
        throw new Error(`${script} did not fail to load as ${code}: ${JSON.stringify(envelope)}`);
      return `${script}:${code}`;
    }),
  );
  await check("script-api", () => {
    succeed(["source", "add", plain, "--apply"]);
    const envelope = succeed([
      "script",
      "run",
      "hello",
      "--user",
      "--input",
      JSON.stringify({ name: "Ada" }),
    ]);
    const output = JSON.stringify(envelope);
    for (const expected of [
      '"greeting":"Hello, Ada"',
      '"times":1',
      '"echoed":"exec-ran"',
      '"written":["gate-out/hello.json"]',
      '"token":"<redacted>"',
    ])
      if (output.includes(expected) === false) throw new Error(`No ${expected} in ${output}`);
    if (output.includes("gate-s3cret")) throw new Error("A secret value reached the result.");
    const runtime = /"runtime":"(node|bun)"/.exec(output)?.[1];
    const expected = settings.runtime;
    if (expected !== undefined && runtime !== expected)
      throw new Error(`The script ran under ${runtime}, not ${expected}.`);
    return `script-api-ran:${runtime}`;
  });
  await check("script-dialect", () => {
    const output = JSON.stringify(succeed(["script", "run", "dialect", "--user", "--input", "{}"]));
    if (output.includes('"tone":"dry"') === false || output.includes('"from":"json"') === false)
      throw new Error(`The dialect script did not run: ${output}`);
  });
  const tsc = settings.tsc;
  if (tsc !== undefined)
    await check("script-api-types", () => {
      // The command under test writes the stub and a tsconfig.json, which tsc then has to honor.
      succeed(["script", "types", plain, "--apply"]);
      writeFileSync(
        join(plain, "scripts/misuse.ts"),
        `import { defineScript } from "@tackup/cli";
  export default defineScript({
    args: { name: { type: "string" } },
    run: async ({ args, secrets, fs }) => {
      void args.nmae;
      void secrets.UNDECLARED;
      await fs.write("x", 1);
    },
  });
  `,
      );
      const typed = spawnSync(tsc, ["-p", "."], { cwd: plain, encoding: "utf8" });
      const errors = typed.stdout.split("\n").filter((line) => line.includes("error TS"));
      if (
        errors.length !== 3 ||
        errors.some((line) => line.startsWith("scripts/misuse.ts") === false)
      )
        throw new Error(`Expected exactly the 3 planted errors in misuse.ts:\n${typed.stdout}`);
      return errors.map((line) => line.replace(/^.*error /, ""));
    });
};

/** Docs are searched and served, or the missing reader names its install command. */
const readerChecks = async ({ settings, world, tack: { run, succeed }, check }: GateContext) => {
  await check("source-check-docs-off", () => {
    // The core checks a source whose docs declare settings no reader accepts, without the reader.
    const source = join(world.scratch, "fixture/docs-off");
    mkdirSync(join(source, "docs"), { recursive: true });
    mkdirSync(join(source, "skills/review"), { recursive: true });
    writeFileSync(join(source, "docs/index.md"), "# Handbook\n");
    writeFileSync(
      join(source, "skills/review/SKILL.md"),
      "---\nname: review\ndescription: Review a change.\n---\nReview.\n",
    );
    writeFileSync(
      join(source, "tack.yaml"),
      "version: 1\nname: docs-off\nskills: [{path: skills}]\ndocs: [{name: handbook, path: docs, reader: {metadata: {}}}]\n",
    );
    const envelope = succeed(["source", "check", source]);
    const [diagnostic] = Array.isArray(envelope["diagnostics"]) ? envelope["diagnostics"] : [];
    if (record(diagnostic)["code"] !== "extension-needed")
      throw new Error(`The check did not say docs is off: ${JSON.stringify(envelope)}`);
  });
  if (settings.readerAbsent === true)
    await check("reader-absent", () => {
      const envelope = run(["extension", "enable", "docs"]);
      const [diagnostic] = Array.isArray(envelope["diagnostics"]) ? envelope["diagnostics"] : [];
      const details = record(record(diagnostic)["details"]);
      const install = Array.isArray(details["command"]) ? details["command"] : [];
      if (
        record(diagnostic)["code"] !== "extension-package-missing" ||
        install.some((word) => typeof word === "string" && word.startsWith("@tackup/docs@")) ===
          false
      )
        throw new Error(`Turning docs on did not name the install: ${JSON.stringify(envelope)}`);
      return install;
    });
  else {
    const searchFinds = () => {
      const result = record(
        succeed(["docs", "search", "ownership", "--project", "gate", "--limit", "1"])["result"],
      );
      if (Array.isArray(result["hits"]) === false || result["hits"].length !== 1)
        throw new Error(`No search hit: ${JSON.stringify(result)}`);
    };
    await check("reader-search", () => {
      succeed(["extension", "enable", "docs"]);
      succeed(["docs", "attach", "handbook", "--project", "gate"]);
      succeed(["sync", "--project", "gate", "--apply"]);
      searchFinds();
    });
    await check("reader-imports", () => {
      // The CLI's package holds no compiler: it takes the one of the reader's package beside it.
      const source = join(world.scratch, "fixture/imports");
      mkdirSync(join(source, "docs"), { recursive: true });
      writeFileSync(
        join(source, "tack.yaml"),
        "version: 1\nname: imports\ndocs: [{name: notes, path: docs}]\n",
      );
      writeFileSync(
        join(source, "docs/_card.tsx"),
        'import { useState } from "react";\nexport const Card = () => <b>{useState<number>(1)[0]}</b>;\n',
      );
      writeFileSync(
        join(source, "docs/healthy.mdx"),
        '# Healthy\n\nimport { Card } from "./_card.tsx"\n\n<Card />\n',
      );
      writeFileSync(join(source, "docs/bad.mdx"), '# Bad\n\nimport "tack-missing-package"\n');
      const { findings } = record(run(["source", "check", source])["result"]);
      const found = (Array.isArray(findings) ? findings : []).map(record);
      if (
        found.length !== 1 ||
        found[0]?.["code"] !== "document-load" ||
        String(found[0]["file"]).endsWith("docs/bad.mdx") === false
      )
        throw new Error(`Expected the one bad import: ${JSON.stringify(findings)}`);
    });
    await check("reader-http", () => readerServesPage(settings, world));
    // Search still finds the page once a reader session has written the project's reader cache.
    await check("reader-search-cached", searchFinds);
  }
};

/** The class every Effect fiber is made from: a file that defines it holds an Effect runtime. */
const effectRuntime = /\bclass FiberImpl\b|\bFiberImpl = class\b/;

/** No process of an installed package loads two Effects. */
const effectChecks = async ({ settings, world, tack: { succeed }, check }: GateContext) => {
  const { scratch } = world;
  if (settings.packageRun === true && settings.runtime === "node")
    await check("one-effect", () => {
      // Node writes one file per process that lists every file the process loaded.
      const coverage = join(scratch, "coverage");
      const commands = [
        ["script", "run", "gate", "--user", "--input", "{}"],
        ...(settings.readerAbsent === true
          ? []
          : [["docs", "search", "ownership", "--project", "gate", "--limit", "1"]]),
      ];
      for (const args of commands) succeed(args, { env: { NODE_V8_COVERAGE: coverage } });
      const runtimes = readdirSync(coverage).map((name) => {
        const loaded: unknown = JSON.parse(readFileSync(join(coverage, name), "utf8"));
        const scripts = record(loaded)["result"];
        return (Array.isArray(scripts) ? scripts : [])
          .map((script) => String(record(script)["url"]))
          .filter((url) => url.startsWith("file:"))
          .map((url) => fileURLToPath(url))
          .filter((path) => effectRuntime.test(readFileSync(path, "utf8")));
      });
      if (
        runtimes.some((files) => files.length > 1) ||
        runtimes.filter((files) => files.length === 1).length < commands.length
      )
        throw new Error(`Expected one Effect in each process: ${JSON.stringify(runtimes)}`);
      return runtimes.flat();
    });
};

/** Runs every check the settings ask for, in the order a user needs them. */
export const runChecks = async (context: GateContext): Promise<void> => {
  await startChecks(context);
  await userChecks(context);
  await scriptChecks(context);
  await readerChecks(context);
  await effectChecks(context);
};
