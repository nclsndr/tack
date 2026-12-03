/** A plain SemVer `0.y.z` version: no pre-release tag and no build metadata. */
const plainVersion = /^0\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;

/** Whether a value is a plain `0.y.z` version. */
export const isPlainVersion = (value: string): boolean => plainVersion.test(value);

/**
 * Resolves a bump request: `patch` raises `z`, `minor` raises `y` and resets `z`, and an explicit
 * plain `0.y.z` value is used as given. Anything else is refused.
 */
export const nextVersion = (current: string, request: string): string => {
  if (request === "patch" || request === "minor") {
    const [, minor = "0", patch = "0"] = current.split(".");
    return request === "patch" ? `0.${minor}.${Number(patch) + 1}` : `0.${Number(minor) + 1}.0`;
  }
  if (isPlainVersion(request) === false)
    throw new Error(`"${request}" is not a plain 0.y.z version, "patch" or "minor".`);
  return request;
};
