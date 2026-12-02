import { extensionManifests } from "@tackup/definitions";
import { expect, it } from "vitest";
import { extensionInstallRefusal, type ExtensionInstallFacts } from "./extension-install.ts";

const facts = (overrides: Partial<ExtensionInstallFacts>): ExtensionInstallFacts => ({
  install: "npm",
  unsupportedManager: undefined,
  payload: { _tag: "missing" },
  version: "0.4.0",
  ...overrides,
});

it.each([
  [
    "a checkout or a release includes it",
    facts({ install: "source", payload: { _tag: "included" } }),
  ],
  [
    "it is installed at Tack's version",
    facts({ payload: { _tag: "installed", version: "0.4.0" } }),
  ],
])("enables docs with only the switch when %s", (_case, input) => {
  expect(extensionInstallRefusal(extensionManifests.docs, input)).toBeUndefined();
});

it("enables an extension that needs no package with only the switch", () => {
  expect(
    extensionInstallRefusal(extensionManifests.scripts, facts({ payload: undefined })),
  ).toBeUndefined();
});

it.each([
  ["npm", ["npm", "install", "--global", "@tackup/docs@0.4.0"]],
  ["bun", ["bun", "add", "--global", "@tackup/docs@0.4.0"]],
  ["source", ["bun", "install"]],
] as const)(
  "refuses docs without @tackup/docs on a %s install, naming its install command",
  (install, command) => {
    expect(extensionInstallRefusal(extensionManifests.docs, facts({ install }))).toEqual({
      code: "extension-package-missing",
      command,
      message: `The docs extension needs @tackup/docs, which installs apart from Tack: run ${command.join(" ")}, then tack extension enable docs again.`,
    });
  },
);

it("refuses @tackup/docs at another version than Tack, naming the matching install", () => {
  expect(
    extensionInstallRefusal(
      extensionManifests.docs,
      facts({ install: "bun", payload: { _tag: "installed", version: "0.3.0" } }),
    ),
  ).toEqual({
    code: "extension-package-version-mismatch",
    command: ["bun", "add", "--global", "@tackup/docs@0.4.0"],
    message:
      "@tackup/docs is 0.3.0, but Tack is 0.4.0: run bun add --global @tackup/docs@0.4.0, then tack extension enable docs again.",
  });
});

it.each(["pnpm", "volta"] as const)(
  "refuses docs on a %s global install, naming the npm install of both packages",
  (manager) => {
    const command = ["npm", "install", "--global", "@tackup/cli@0.4.0", "@tackup/docs@0.4.0"];
    expect(
      extensionInstallRefusal(
        extensionManifests.docs,
        facts({ unsupportedManager: manager, payload: { _tag: "installed", version: "0.4.0" } }),
      ),
    ).toEqual({
      code: "extension-package-missing",
      command,
      installer: manager,
      message: `The docs extension needs @tackup/docs beside Tack, which a ${manager} global install cannot hold. Install Tack with npm or Bun instead, such as ${command.join(" ")}, then run tack extension enable docs again.`,
    });
  },
);
