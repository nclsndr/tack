import type { TaskContext } from "../../src/contract.ts";
import { fixtureScript } from "../fixture-script.ts";

/** The `onboarding-world` script the root `tack.yaml` declares. */
export const onboardingWorld = fixtureScript("onboarding-world");

/**
 * Builds the onboarding world in a task's `/world` and proves its Git project is clean, so a task's
 * `prepare` starts from the machine a person onboards Tack on. Returns container paths.
 */
export async function prepareOnboardingWorld(context: TaskContext) {
  const built = await onboardingWorld.run(context, ["--into", "/world"]);
  const path = (key: string) => {
    const value = built[key];
    if (typeof value !== "string") throw new Error(`The onboarding world names no ${key}`);
    return value;
  };
  const world = { home: path("home"), skills: path("skills"), project: path("project") };
  const status = await context.exec({
    argv: ["git", "status", "--porcelain"],
    cwd: world.project,
  });
  if (status.exitCode !== 0 || status.stdout !== "")
    throw new Error(`The onboarding project is not clean: ${status.stdout}${status.stderr}`);
  return world;
}
