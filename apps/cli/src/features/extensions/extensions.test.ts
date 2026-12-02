import { expectWriterGuarded, withStateFixture } from "#test/support/state-fixture.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem } from "effect";
import type { PayloadPackage } from "../../domain/self/packages.ts";
import { Installation } from "../../services/installation.ts";
import { readState, type StateOptions } from "../../services/state-store.ts";
import type { ExtensionId } from "@tackup/definitions";
import { switchExtensionOff, switchExtensionOn } from "../switches/extension-switch.ts";
import { currentVersionReport } from "../../version.ts";
import { extensionsCheck, listExtensions, requireReaderPayload } from "./extensions.ts";

/** An npm package run that finds `@tackup/docs` as `docs`, or a pnpm one when `manager` says so. */
const packageRun = (docs: PayloadPackage, manager?: "pnpm") =>
  Effect.provideService(Installation, {
    kind: "npm",
    ...(manager === undefined ? {} : { unsupportedManager: manager }),
    payloadPackage: () => Effect.succeed(docs),
    crashPoint: () => Effect.void,
  });

const version = currentVersionReport().version;

/** Switches an extension on or off, as its command does from the home. */
const enableExtension = (options: StateOptions, extension: ExtensionId) =>
  switchExtensionOn(options, extension, { cwd: "/", slots: { id: extension } });
const disableExtension = (options: StateOptions, extension: ExtensionId) =>
  switchExtensionOff(options, extension, "/");

it.layer(LiveTestLayer)("extensions", (extensionIt) => {
  extensionIt.effect("starts the reader only while its payload is at Tack's version", () =>
    Effect.gen(function* () {
      const install = ["npm", "install", "--global", `@tackup/docs@${version}`];
      yield* requireReaderPayload().pipe(packageRun({ _tag: "installed", version }));
      yield* requireReaderPayload();
      expect(
        yield* requireReaderPayload().pipe(packageRun({ _tag: "missing" }), Effect.flip),
      ).toMatchObject({
        _tag: "PayloadUnavailableError",
        code: "reader-not-installed",
        command: install,
        next: [install],
        message: `The docs extension needs @tackup/docs, which installs apart from Tack: run ${install.join(" ")}, then tack docs serve again.`,
      });
      expect(
        yield* requireReaderPayload().pipe(
          packageRun({ _tag: "installed", version: "0.0.1" }),
          Effect.flip,
        ),
      ).toMatchObject({ code: "reader-version-mismatch", command: install });
      const unsupported = yield* requireReaderPayload().pipe(
        packageRun({ _tag: "missing" }, "pnpm"),
        Effect.flip,
      );
      expect(unsupported).toMatchObject({ code: "reader-not-installed" });
      expect(unsupported).not.toHaveProperty("command");
    }),
  );

  extensionIt.effect(
    "lists both extensions off, and what a checkout finds of the docs package",
    () =>
      withStateFixture(({ options }) =>
        Effect.gen(function* () {
          expect(yield* listExtensions(options)).toEqual({
            kind: "extensions",
            extensions: [
              {
                id: "docs",
                title: "Docs",
                summary: "attach, mount, search and serve documentation",
                enabled: false,
                payloadPackage: { name: "@tackup/docs", state: "included" },
              },
              {
                id: "scripts",
                title: "Scripts",
                summary: "run the scripts sources declare",
                enabled: false,
              },
            ],
          });
          expect(yield* extensionsCheck(options, (argv) => argv)).toEqual({
            id: "extensions",
            outcome: "ok",
            message: "No extension is enabled.",
          });
        }),
      ),
  );

  extensionIt.effect(
    "enables and disables at once, keeping the extensions' order and the other switch",
    () =>
      withStateFixture(({ options }) =>
        Effect.gen(function* () {
          expect(yield* enableExtension(options, "scripts")).toEqual({
            kind: "extension-change",
            extension: "scripts",
            enabled: true,
            changed: true,
            enabledExtensions: ["scripts"],
          });
          expect((yield* enableExtension(options, "docs")).enabledExtensions).toEqual([
            "docs",
            "scripts",
          ]);
          expect((yield* enableExtension(options, "docs")).changed).toBe(false);
          expect((yield* readState(options)).data.enabledExtensions).toEqual(["docs", "scripts"]);
          expect((yield* extensionsCheck(options, (argv) => argv)).message).toBe(
            "Enabled: docs, scripts.",
          );

          expect(yield* disableExtension(options, "docs")).toMatchObject({
            enabled: false,
            changed: true,
            enabledExtensions: ["scripts"],
          });
          yield* disableExtension(options, "scripts");
          // With none enabled, the state holds no switch at all, as before any enable.
          expect((yield* readState(options)).data).not.toHaveProperty("enabledExtensions");
        }),
      ),
  );

  extensionIt.effect("reports the docs package a package run finds beside it", () =>
    withStateFixture(({ options }) =>
      Effect.gen(function* () {
        const listed = (docs: PayloadPackage) =>
          listExtensions(options).pipe(
            Effect.map(({ extensions }) => extensions[0]?.payloadPackage),
            packageRun(docs),
          );
        expect(yield* listed({ _tag: "missing" })).toEqual({
          name: "@tackup/docs",
          state: "missing",
        });
        expect(yield* listed({ _tag: "installed", version: "0.3.0" })).toEqual({
          name: "@tackup/docs",
          state: "installed",
          version: "0.3.0",
        });
      }),
    ),
  );

  extensionIt.effect(
    "refuses to enable docs before its package is installed, then enables it after",
    () =>
      withStateFixture(({ options, statePath }) =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const before = yield* fileSystem.readFileString(statePath);
          const install = ["npm", "install", "--global", `@tackup/docs@${version}`];
          const refused = yield* enableExtension(options, "docs").pipe(
            packageRun({ _tag: "missing" }),
            Effect.flip,
          );
          expect(refused).toMatchObject({
            _tag: "ExtensionError",
            code: "extension-package-missing",
            extension: "docs",
            command: install,
            next: [install, ["tack", "extension", "enable", "docs"]],
          });
          expect(yield* fileSystem.readFileString(statePath)).toBe(before);

          const unsupported = yield* enableExtension(options, "docs").pipe(
            packageRun({ _tag: "installed", version }, "pnpm"),
            Effect.flip,
          );
          expect(unsupported).toMatchObject({ code: "extension-install-unsupported" });
          expect(unsupported).not.toHaveProperty("next");

          const enabled = yield* enableExtension(options, "docs").pipe(
            packageRun({ _tag: "installed", version }),
          );
          expect(enabled.enabledExtensions).toEqual(["docs"]);
        }),
      ),
  );

  extensionIt.effect("fails the doctor check when an enabled extension lost its package", () =>
    withStateFixture(({ options }) =>
      Effect.gen(function* () {
        yield* enableExtension(options, "docs");
        yield* enableExtension(options, "scripts");
        expect(
          yield* extensionsCheck(options, (argv) => argv).pipe(
            packageRun({ _tag: "installed", version: "0.0.1" }),
          ),
        ).toEqual({
          id: "extensions",
          outcome: "failed",
          message: `@tackup/docs is 0.0.1, but Tack is ${version}: run npm install --global @tackup/docs@${version}, then tack extension enable docs again.`,
          subjects: ["docs"],
          next: ["npm", "install", "--global", `@tackup/docs@${version}`],
        });
        const unsupported = yield* extensionsCheck(options, (argv) => argv).pipe(
          packageRun({ _tag: "installed", version }, "pnpm"),
        );
        expect(unsupported).toMatchObject({ outcome: "failed", subjects: ["docs"] });
        expect(unsupported).not.toHaveProperty("next");
      }),
    ),
  );

  extensionIt.effect("writes the switch under the state lock", () =>
    withStateFixture(({ options, stateDirectory }) =>
      expectWriterGuarded(stateDirectory, enableExtension(options, "scripts")),
    ),
  );
});
