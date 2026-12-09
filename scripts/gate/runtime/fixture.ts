import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { run } from "../../shared/process.ts";
import type { GateWorld } from "./world.ts";

/** The line of `typed-fault.ts` that fails: types come before the expression that throws. */
export const typedFaultLine =
  "const teams = (manifest: Manifest): ReadonlyArray<string> => manifest.owners!.map((owner: Owner) => owner.team);";
const typedFaultSource = `import { defineScript } from "@tackup/cli";
type Owner = { readonly team: string };
type Manifest = { readonly owners?: ReadonlyArray<Owner> };
${typedFaultLine}
export default defineScript({ run: async () => teams({}) });
`;

/** Writes the sources, the project and the hostile directory the checks use. */
export const writeFixture = (world: GateWorld): void => {
  const { scratch, home, hostile, source, project, plain, environment } = world;
  const git = (cwd: string, args: ReadonlyArray<string>) =>
    run("git", ["-c", "user.name=Tack", "-c", "user.email=tack@example.test", ...args], {
      cwd,
      env: environment,
    });
  for (const path of [home, hostile, project, join(scratch, "tmp"), join(source, "scripts")])
    mkdirSync(path, { recursive: true });
  mkdirSync(join(source, "handbook"), { recursive: true });
  writeFileSync(join(hostile, ".env"), `TACK_STATE_DIR=${join(scratch, "poisoned")}\n`);
  writeFileSync(join(hostile, "bunfig.toml"), 'preload = ["./preload.ts"]\n');
  writeFileSync(
    join(hostile, "preload.ts"),
    `require("node:fs").writeFileSync(${JSON.stringify(join(scratch, "preloaded"))}, "");\n`,
  );
  writeFileSync(
    join(source, "tack.yaml"),
    [
      "version: 1",
      "name: source",
      "scripts:",
      "  - name: gate",
      "    path: scripts/gate.ts",
      "    description: Prove the worker runs.",
      "  - name: shell",
      "    path: scripts/shell.ts",
      "    description: Prove the Shell capability runs.",
      "  - name: floating",
      "    path: scripts/floating.ts",
      "    description: Prove an error that escapes run ends the run.",
      "  - name: exits",
      "    path: scripts/exits.ts",
      "    description: Prove process.exit ends the run.",
      "  - name: typed-fault",
      "    path: scripts/typed-fault.ts",
      "    description: Prove a fault after types is placed at its TypeScript column.",
      "  - name: syntax",
      "    path: scripts/syntax.ts",
      "    description: Prove a syntax error names its place.",
      "  - name: missing-file",
      "    path: scripts/missing-file.ts",
      "    description: Prove a missing import names the import.",
      "  - name: missing-package",
      "    path: scripts/missing-package.ts",
      "    description: Prove a missing package names the package.",
      "docs:",
      "  - name: handbook",
      "    path: handbook",
      "",
    ].join("\n"),
  );
  writeFileSync(
    join(source, "handbook/index.md"),
    "---\ntitle: Handbook\n---\n# Handbook\n\nSource ownership.\n",
  );
  writeFileSync(
    join(source, "package.json"),
    JSON.stringify({ name: "runtime-gate-source", private: true, type: "module" }),
  );
  writeFileSync(
    join(source, "scripts/gate.ts"),
    `import { defineScript } from "@tackup/cli";
export default defineScript({ run: () => "worker-ran:" + ("Bun" in globalThis ? "bun" : "node") });
`,
  );
  writeFileSync(
    join(source, "scripts/shell.ts"),
    `import { defineScript } from "@tackup/cli";
export default defineScript({ run: async ({ exec }) => (await exec("echo", ["shell-ran"])).stdout.trim() });
`,
  );
  // A worker that ended this way once hung on Node until the run's timeout.
  writeFileSync(
    join(source, "scripts/floating.ts"),
    `import { defineScript } from "@tackup/cli";
export default defineScript({
  run: async ({ signal }) => {
    void Promise.reject(new Error("floating-ran"));
    await new Promise((resolve) => signal.addEventListener("abort", resolve));
  },
});
`,
  );
  writeFileSync(
    join(source, "scripts/exits.ts"),
    `import { defineScript } from "@tackup/cli";
export default defineScript({ run: () => process.exit(4) });
`,
  );
  writeFileSync(join(source, "scripts/typed-fault.ts"), typedFaultSource);
  // Each runtime words these load failures its own way; the run names the same place for both.
  writeFileSync(
    join(source, "scripts/syntax.ts"),
    'import { defineScript } from "@tackup/cli";\nconst broken = { name: ; };\nexport default defineScript({ run: () => broken });\n',
  );
  writeFileSync(
    join(source, "scripts/missing-file.ts"),
    'import { defineScript } from "@tackup/cli";\nimport { helper } from "./lib/missing-helper";\nexport default defineScript({ run: () => helper() });\n',
  );
  writeFileSync(
    join(source, "scripts/missing-package.ts"),
    'import { defineScript } from "@tackup/cli";\nimport pad from "gate-missing-package/pad";\nexport default defineScript({ run: () => pad() });\n',
  );
  // A script-API source installs nothing; a decoy under the API's name must never load.
  mkdirSync(join(plain, "scripts"), { recursive: true });
  mkdirSync(join(plain, "node_modules/@tackup/cli"), { recursive: true });
  writeFileSync(
    join(plain, "node_modules/@tackup/cli/package.json"),
    JSON.stringify({ name: "@tackup/cli", type: "module", exports: "./index.js" }),
  );
  writeFileSync(
    join(plain, "node_modules/@tackup/cli/index.js"),
    'throw new Error("The installed decoy loaded.");\n',
  );
  writeFileSync(
    join(plain, "tack.yaml"),
    "version: 1\nname: plain\nscripts:\n  - name: hello\n    path: scripts/hello.ts\n    description: Prove the script API.\n  - name: dialect\n    path: scripts/dialect.ts\n    description: Prove the TypeScript dialect.\n",
  );
  writeFileSync(
    join(plain, "scripts/hello.ts"),
    `import { defineScript } from "@tackup/cli";
export default defineScript({
  args: { name: { type: "string" }, times: { type: "number", default: 1 } },
  secrets: ["API_TOKEN"],
  run: async ({ args, secrets, exec, fs, log }) => {
    log("token", secrets.API_TOKEN);
    const echoed = (await exec("echo", ["exec-ran"])).stdout.trim();
    await fs.writeJson("gate-out/hello.json", { name: args.name });
    return {
      greeting: "Hello, " + args.name,
      times: args.times,
      echoed,
      written: await fs.list("gate-out/*.json"),
      token: secrets.API_TOKEN,
      runtime: "Bun" in globalThis ? "bun" : "node",
    };
  },
});
`,
  );
  // Bun's TypeScript dialect, which Node's own type stripping refuses.
  writeFileSync(
    join(plain, "scripts/shape.ts"),
    "export type Shape = { readonly tone: string };\n",
  );
  writeFileSync(join(plain, "scripts/data.json"), '{ "from": "json" }\n');
  writeFileSync(
    join(plain, "scripts/dialect.ts"),
    `import { defineScript } from "@tackup/cli";
import { Shape } from "./shape";
import data from "./data.json";
enum Tone { Warm = "warm", Dry = "dry" }
class Greeter { constructor(private readonly tone: Tone) {} shape(): Shape { return { tone: this.tone }; } }
export default defineScript({ run: () => ({ ...new Greeter(Tone.Dry).shape(), ...data }) });
`,
  );
  git(scratch, ["init", "--quiet", project]);
  git(project, ["commit", "--quiet", "--allow-empty", "-m", "init"]);
};
