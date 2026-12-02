import { defineCommand, type HelpRow } from "@tackup/definitions";
import { UpgradeGuideSchema } from "../../domain/self/upgrade-guide.ts";

const description =
  "Tack never upgrades itself: report how this Tack was installed and the command that upgrades it, such as npm install --global @tackup/cli@latest. Uses no network and changes nothing";

/** The row `upgrade` and `upgrade status` share. */
const upgradeRow: HelpRow = {
  group: "maintain",
  usage: "upgrade [status]",
  summary: "the command that upgrades this Tack",
};

/** `tack upgrade`: how to upgrade the running Tack, which its package manager owns. */
export const upgrade = defineCommand({
  tag: "upgrade",
  owner: "core",
  grammar: {},
  writes: "nothing",
  stable: true,
  payloads: { result: UpgradeGuideSchema },
  help: { row: upgradeRow, description, examples: [{ command: "tack upgrade" }] },
});

/** `tack upgrade status`: the same report as `tack upgrade`. */
export const upgradeStatus = defineCommand({
  tag: "upgrade-status",
  owner: "core",
  grammar: {},
  writes: "nothing",
  stable: true,
  payloads: { result: UpgradeGuideSchema },
  help: { row: upgradeRow, description, examples: [{ command: "tack upgrade status" }] },
});
