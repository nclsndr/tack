import { posixPath } from "./posix-path.ts";

/**
 * Where the reader saves a project's reviews, inside the state directory: `pending/` until an
 * agent receives a batch, `received/` after. It is keyed by the project's name, not by checkout,
 * so an agent in another worktree of the project receives the reviews too.
 */
export const reviewDirectory = (stateDirectory: string, projectName: string) =>
  posixPath.join(stateDirectory, "reviews", projectName);
