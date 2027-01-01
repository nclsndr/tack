import { Config, ConfigProvider, Effect, Option } from "effect";
import { homeUnavailableMessage, operatorHome } from "../../domain/setup/operator-home.ts";
import type { StateOptions } from "../../services/state-store.ts";
import { HostConfigurationError } from "../envelope/errors.ts";
import { HostEnvironment } from "./host-environment.ts";

/**
 * The state options the host reads from its environment: the state directory from `--state-dir`
 * (`stateDirectory`) or `TACK_STATE_DIR`, and the home whenever `HOME` names one. Without one it
 * fails only where the home is needed: to locate the default state, or when `homeWhenConfigured`
 * asks for it even though a state directory is set.
 */
export const hostStateOptions = Effect.fnUntraced(function* (
  stateDirectory: string | undefined,
  homeWhenConfigured: boolean,
) {
  const hostEnvironment = yield* HostEnvironment;
  const provider = ConfigProvider.fromEnv({
    env: Object.fromEntries(
      Object.entries(hostEnvironment).flatMap(([name, value]) =>
        value === undefined ? [] : [[name, value]],
      ),
    ),
    preserveEmptyStrings: true,
  });
  const environmentStateDirectory = yield* Config.String("TACK_STATE_DIR")
    .pipe(Config.option)
    .parse(provider)
    .pipe(
      Effect.mapError(
        // Coverage skip: an optional string read from the environment cannot fail to decode.
        /* v8 ignore next -- @preserve */
        () =>
          new HostConfigurationError({
            code: "state-directory-environment-invalid",
            message: "The state-directory environment value is invalid.",
          }),
      ),
    );
  const configuredStateDirectory =
    stateDirectory ?? Option.getOrUndefined(environmentStateDirectory);
  const located: StateOptions =
    configuredStateDirectory === undefined ? {} : { stateDirectory: configuredStateDirectory };
  const homeDirectory = operatorHome(hostEnvironment);
  if (homeDirectory !== undefined) return { ...located, homeDirectory } satisfies StateOptions;
  return configuredStateDirectory === undefined || homeWhenConfigured
    ? yield* new HostConfigurationError({
        code: "home-directory-unavailable",
        message: homeUnavailableMessage,
      })
    : located;
});
