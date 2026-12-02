import { Effect } from "effect";
import { runDoctor } from "../../features/doctor/doctor.ts";
import { asHostFailure, HostConfigurationError } from "../envelope/errors.ts";
import { doctorOutcome } from "../envelope/outcomes.ts";
import { doctor } from "../commands/doctor.ts";
import { renderDoctor } from "../human/doctor.ts";
import { implement } from "./route.ts";

/** `tack doctor`: the machine-wide health report of the home and the state; it changes nothing. */
export const doctorCommand = implement(doctor, {
  needsHome: () => true,
  view: renderDoctor,
  run: (_input, { stateOptions }) =>
    Effect.gen(function* () {
      const home = stateOptions.homeDirectory;
      // Coverage skip: the host supplies a home to every route that needs one; this narrows it.
      /* v8 ignore next -- @preserve */
      if (home === undefined)
        return yield* new HostConfigurationError({
          code: "home-directory-unavailable",
          message: "The operator home directory is unavailable.",
        });
      return doctorOutcome(
        yield* runDoctor(stateOptions, home).pipe(Effect.mapError(asHostFailure)),
      );
    }),
});
