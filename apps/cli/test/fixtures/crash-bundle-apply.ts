import { Effect, FileSystem } from "effect";
import { ApplicationLive } from "../../src/bootstrap/application-layer.ts";
import { runCli } from "../../src/cli/host/run.ts";
import { runMain } from "../../src/platform/process/main-runtime.ts";

const crashPath = process.env["TACK_TEST_CRASH_PATH"];
if (crashPath === undefined) throw new Error("TACK_TEST_CRASH_PATH is required");

/**
 * The file system of the CLI, which kills this process while it writes the file
 * `TACK_TEST_CRASH_PATH` of a bundle payload: the file is left empty. The copy the apply checks in
 * the temporary folder is written whole, as only a path under the `bundles` folder counts.
 */
const crashing = (live: FileSystem.FileSystem): FileSystem.FileSystem => {
  const crashIn = (target: string) =>
    target.includes("/bundles/") && target.endsWith(`/${crashPath}`)
      ? live
          .writeFileString(target, "")
          .pipe(Effect.andThen(Effect.sync(() => process.kill(process.pid, "SIGKILL"))))
      : Effect.void;
  return {
    ...live,
    writeFile: (target, data, options) =>
      crashIn(target).pipe(Effect.andThen(live.writeFile(target, data, options))),
    writeFileString: (target, data, options) =>
      crashIn(target).pipe(Effect.andThen(live.writeFileString(target, data, options))),
  };
};

// The whole CLI, as `bootstrap/main.ts` runs it, over that file system.
runMain(
  runCli().pipe(
    Effect.updateService(FileSystem.FileSystem, crashing),
    Effect.provide(ApplicationLive),
  ),
  { disableErrorReporting: true },
);
