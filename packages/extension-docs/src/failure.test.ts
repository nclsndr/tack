import { expect, it } from "vitest";
import { readerUnavailable } from "./failure.ts";

const command = ["npm", "install", "--global", "@tackup/docs@0.4.0"];

it.each([
  ["extension-package-missing", "reader-not-installed", {}],
  ["extension-package-version-mismatch", "reader-version-mismatch", {}],
  ["extension-package-missing", "reader-not-installed", { installer: "pnpm" }],
] as const)(
  "words a payload refusal %s as %s of the reader, with %o",
  (code, worded, installer) => {
    expect(
      readerUnavailable({ code, command, message: "Install it.", ...installer }),
    ).toMatchObject({
      classification: "invalid-configuration",
      code: worded,
      message: "Install it.",
      details: { command, ...installer },
      next: [command],
    });
  },
);
