/**
 * The operator's home folder, as `HOME` names it in `environment`. An empty `HOME` names no folder,
 * so it is as unknown as an unset one: a path joined to it would fall in the current folder.
 */
export const operatorHome = (
  environment: Readonly<Record<string, string | undefined>>,
): string | undefined => {
  const home = environment["HOME"];
  return home === "" ? undefined : home;
};
