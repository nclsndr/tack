import { afterAll, beforeAll, expect, test } from "bun:test";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const otherPlatform = process.platform === "linux" ? "darwin" : "linux";
let server: ChildProcess;
let registry: string;
beforeAll(async () => {
  const root = await mkdtemp(join(tmpdir(), "tack-npm-registry-"));
  await mkdir(join(root, "lock"));
  await writeFile(join(root, "cli.tgz"), "packed cli");
  await writeFile(
    join(root, "lock/package-lock.json"),
    JSON.stringify({
      packages: {
        "": { dependencies: { "@ada/cli": "file:../cli.tgz" } },
        "node_modules/@ada/cli": {
          version: "0.1.0",
          resolved: "file:../cli.tgz",
          integrity: "sha512-a",
          license: "MIT",
          bin: { ada: "main.js" },
          dependencies: { native: "1.0.0" },
        },
        "node_modules/native": {
          version: "1.0.0",
          resolved: "file:../absent.tgz",
          integrity: "sha512-b",
          os: [otherPlatform],
        },
        "node_modules/@ada/cli/node_modules/bundled": { version: "2.0.0", inBundle: true },
      },
    }),
  );
  const built = spawnSync(
    process.execPath,
    [
      join(import.meta.dir, "npm-registry-build.mjs"),
      join(root, "lock/package-lock.json"),
      join(root, "registry"),
    ],
    { encoding: "utf8" },
  );
  expect(built.stderr).toBe("");
  server = spawn(
    process.execPath,
    [join(import.meta.dir, "npm-registry.mjs"), join(root, "registry")],
    { env: { ...process.env, npm_config_registry: "http://127.0.0.1:0" } },
  );
  registry = await new Promise((resolve) => {
    server.stdout?.on("data", (line) =>
      resolve(`http://127.0.0.1:${String(line).replace(/\D/g, "")}`),
    );
  });
});
afterAll(() => {
  server.kill();
});

test("serves a locked package's document and its tarball", async () => {
  const response = await fetch(`${registry}/@ada%2fcli`);

  expect(await response.json()).toEqual({
    name: "@ada/cli",
    "dist-tags": { latest: "0.1.0" },
    versions: {
      "0.1.0": {
        name: "@ada/cli",
        version: "0.1.0",
        bin: { ada: "main.js" },
        dependencies: { native: "1.0.0" },
        dist: { tarball: `${registry}/-/@ada-cli-0.1.0.tgz`, integrity: "sha512-a" },
      },
    },
  });
  const tarball = await fetch(`${registry}/-/@ada-cli-0.1.0.tgz`);
  expect(await tarball.text()).toBe("packed cli");
});

test("keeps the document of another platform's package, without its tarball", async () => {
  const response = await fetch(`${registry}/native`);

  expect(await response.json()).toMatchObject({ versions: { "1.0.0": { os: [otherPlatform] } } });
  expect((await fetch(`${registry}/-/native-1.0.0.tgz`)).status).toBe(404);
});

test.each(["absent", "bundled", "-/../registry.json"])("has no %s", async (path) => {
  expect((await fetch(`${registry}/${path}`)).status).toBe(404);
});
