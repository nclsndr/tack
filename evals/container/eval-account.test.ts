import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(import.meta.dir, "eval-account.mjs");
const neutralize = (config: string) =>
  spawnSync("node", [script, config, "Eval Agent", "eval@example.invalid"], { encoding: "utf8" });
const signedIn = {
  numStartups: 3,
  oauthAccount: {
    accountUuid: "account-uuid",
    emailAddress: "ada@example.com",
    organizationUuid: "organization-uuid",
    displayName: "ada",
    fullName: "Ada Lovelace",
    organizationName: "ada@example.com's Organization",
    billingType: "stripe_subscription",
    profileFetchedAt: 1,
  },
};

test("puts the eval person in place of the signed-in account and keeps the sign-in", async () => {
  const config = join(await mkdtemp(join(tmpdir(), "tack-eval-account-")), ".claude.json");
  await writeFile(config, JSON.stringify(signedIn), { mode: 0o600 });
  const before = Date.now();

  const result = neutralize(config);

  expect(result.stderr).toBe("");
  expect(result.status).toBe(0);
  const neutral = JSON.parse(await readFile(config, "utf8"));
  expect(neutral).toEqual({
    numStartups: 3,
    oauthAccount: {
      ...signedIn.oauthAccount,
      emailAddress: "eval@example.invalid",
      displayName: "Eval Agent",
      fullName: "Eval Agent",
      organizationName: "Eval Agent",
      profileFetchedAt: expect.any(Number),
    },
  });
  // A fresh profile is not fetched again, so the account's own email does not come back.
  expect(neutral.oauthAccount.profileFetchedAt).toBeGreaterThanOrEqual(before);
  expect((await stat(config)).mode & 0o777).toBe(0o600);
  expect(JSON.stringify(neutral)).not.toContain("ada");
});

test.each([
  ["no configuration yet", undefined],
  ["no signed-in account", JSON.stringify({ numStartups: 1 })],
])("leaves a configuration with %s as it is", async (_case, text) => {
  const config = join(await mkdtemp(join(tmpdir(), "tack-eval-account-")), ".claude.json");
  if (text !== undefined) await writeFile(config, text);

  const result = neutralize(config);

  expect(result.stderr).toBe("");
  expect(result.status).toBe(0);
  if (text === undefined) expect(existsSync(config)).toBe(false);
  else expect(await readFile(config, "utf8")).toBe(text);
});

test("refuses a configuration it cannot read, so the agent never starts with the account", async () => {
  const config = join(await mkdtemp(join(tmpdir(), "tack-eval-account-")), ".claude.json");
  await writeFile(config, "{ not json");

  const result = neutralize(config);

  expect(result.status).not.toBe(0);
  expect(await readFile(config, "utf8")).toBe("{ not json");
});
