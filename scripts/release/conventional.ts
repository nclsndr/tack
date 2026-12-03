/** A commit title in the Conventional Commits form. */
export type ConventionalTitle = {
  readonly type: string;
  readonly scope: string | undefined;
  readonly breaking: boolean;
  readonly summary: string;
};

const form = /^(?<type>[a-z]+)(?:\((?<scope>[^)]*)\))?(?<breaking>!)?: (?<summary>.+)$/;

/** Reads a commit title such as `feat(cli)!: drop a flag`, or `undefined` for another form. */
export const parseTitle = (title: string): ConventionalTitle | undefined => {
  const groups = form.exec(title)?.groups;
  return groups === undefined
    ? undefined
    : {
        type: groups["type"] ?? "",
        scope: groups["scope"],
        breaking: groups["breaking"] === "!",
        summary: groups["summary"] ?? "",
      };
};
