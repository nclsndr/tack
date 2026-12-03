/**
 * Which shipped files still hold a switch that only tests set: a published package ignores them, so
 * its build drops their names. No name at all proves nothing, so it is a fault too.
 */
export const testSwitchFaults = (
  files: Readonly<Record<string, string>>,
  names: ReadonlyArray<string>,
): ReadonlyArray<string> =>
  names.length === 0
    ? ["No test switch is named, so nothing is checked."]
    : Object.entries(files).flatMap(([file, text]) =>
        names.flatMap((name) =>
          text.includes(name) ? [`${file} holds ${name}, a switch only tests set.`] : [],
        ),
      );
