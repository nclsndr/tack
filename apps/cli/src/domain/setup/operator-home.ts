/** What a command that needs the home folder answers when {@link operatorHome} knows none. */
export const homeUnavailableMessage =
  "The operator home directory is unavailable: HOME must be set to an absolute path.";

/**
 * The operator's home folder, as `HOME` names it in `environment`. A `HOME` that is not an absolute
 * path, an empty one included, names no folder, so it is as unknown as an unset one: a path joined
 * to it would fall in the current folder.
 */
export const operatorHome = (
  environment: Readonly<Record<string, string | undefined>>,
): string | undefined => {
  const home = environment["HOME"];
  return home?.startsWith("/") === true ? home : undefined;
};
