import { readFileSync, renameSync, statSync, writeFileSync } from "node:fs";

// Claude Code tells the model the signed-in account's email, which it reads from its configuration.
// Before each launch, the eval person takes the place of the account's email and names there, and
// the profile counts as just fetched, so Claude Code does not fetch the account's own again. The
// sign-in itself, in .credentials.json, is untouched.
const [config, name, email] = process.argv.slice(2);
let text;
try {
  text = readFileSync(config, "utf8");
} catch (error) {
  if (error.code === "ENOENT") process.exit(0);
  throw error;
}
const settings = JSON.parse(text);
const account = settings.oauthAccount;
if (typeof account !== "object" || account === null) process.exit(0);
settings.oauthAccount = {
  ...account,
  emailAddress: email,
  displayName: name,
  fullName: name,
  organizationName: name,
  profileFetchedAt: Date.now(),
};
const next = `${config}.eval-account`;
writeFileSync(next, JSON.stringify(settings, null, 2), { mode: statSync(config).mode & 0o777 });
renameSync(next, config);
