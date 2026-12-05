import { defineCommand } from "@tackup/definitions";
import { UpgradeGuideSchema } from "../../domain/self/upgrade-guide.ts";

/** `tack upgrade`: how to upgrade the running Tack, which its package manager owns. */
export const upgrade = defineCommand({
  tag: "upgrade",
  owner: "core",
  grammar: {},
  writes: "nothing",
  stable: true,
  payloads: { result: UpgradeGuideSchema },
  help: {
    row: { group: "maintain", usage: "upgrade", summary: "the command that upgrades this Tack" },
    description:
      "Tack never upgrades itself: report how this Tack was installed and the command that upgrades it, such as npm install --global @tackup/cli@latest. Uses no network and changes nothing",
    examples: [{ command: "tack upgrade" }],
  },
});
