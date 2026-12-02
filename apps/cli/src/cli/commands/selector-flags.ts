import { Flag } from "effect/cli";
import { ProjectNameSchema } from "../../domain/projects/project-schema.ts";
import { optionalFlag, optionalStringFlag } from "./flag-utils.ts";

/** Current-directory override used by target-aware command families. */
export const cwdFlag = optionalStringFlag("cwd", "Resolve the target from this directory");

/** Project selector flag. */
export const projectFlag = optionalFlag(
  Flag.String("project").pipe(Flag.withSchema(ProjectNameSchema)),
  "Select a registered project",
);
