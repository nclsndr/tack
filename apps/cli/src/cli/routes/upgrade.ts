import { type ExtensionManifest, extensionManifests } from "@tackup/definitions";
import { Effect } from "effect";
import { EnabledExtensions } from "../commands/enabled-extensions.ts";
import { upgradeGuide } from "../../domain/self/upgrade-guide.ts";
import { Installation } from "../../services/installation.ts";
import { currentVersionReport } from "../../version.ts";
import { resultOutcome } from "../envelope/outcomes.ts";
import { upgrade, upgradeStatus } from "../commands/upgrade.ts";
import { renderUpgradeGuide } from "../human/upgrade.ts";
import { implement } from "./route.ts";

/**
 * How to upgrade the running Tack and the payload packages of its enabled extensions. It changes
 * nothing, and knows the enabled extensions from the host's read before parsing.
 */
const guide = () =>
  Effect.gen(function* () {
    const { version, stamp } = currentVersionReport();
    const installation = yield* Installation;
    const payloads = [...(yield* EnabledExtensions)].flatMap((extension) => {
      const manifest: ExtensionManifest = extensionManifests[extension];
      return manifest.payloadPackage === undefined ? [] : [manifest.payloadPackage];
    });
    return resultOutcome(upgradeGuide(installation.kind, version, stamp, payloads));
  });

/** Tack never upgrades itself; `tack upgrade` and `upgrade status` name the command that does. */
export const upgradeCommands = [
  implement(upgrade, { stateless: true, view: renderUpgradeGuide, run: guide }),
  implement(upgradeStatus, { stateless: true, view: renderUpgradeGuide, run: guide }),
] as const;
