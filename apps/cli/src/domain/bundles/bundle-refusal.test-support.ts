import { Result } from "effect";
import type { BundleError } from "./bundle-error.ts";

/**
 * The code and message of a bundle refusal, so a test asserts which rule refused.
 *
 * @returns `undefined` when `result` succeeded, so `toEqual` on the expected refusal fails.
 */
export const refusalOf = (result: Result.Result<unknown, BundleError>) =>
  Result.isFailure(result)
    ? { code: result.failure.code, message: result.failure.message }
    : undefined;
