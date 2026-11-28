import { BundleError } from "./bundle-error.ts";

/**
 * The code and message of the bundle refusal `run` raises, so a test asserts which rule refused.
 *
 * @returns `undefined` when `run` refuses nothing, and any other error unchanged, so `toEqual`
 *   on the expected refusal fails in both cases.
 */
export const refusalOf = (run: () => unknown) => {
  try {
    run();
    return undefined;
  } catch (error) {
    return error instanceof BundleError ? { code: error.code, message: error.message } : error;
  }
};
