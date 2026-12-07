/**
 * Whether a variable is one Git reads. Git exports `GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE`
 * and others to hooks and to the commands of `rebase --exec` or `bisect run`, and `GIT_CONFIG*`
 * can add any setting: a test that inherits them runs its fixture Git against the real clone.
 */
const isGitVariable = (name: string) => name.startsWith("GIT_");

/**
 * Removes every inherited `GIT_*` variable from this process, so the Git that a test, the CLI in
 * process or a spawned CLI starts finds only the repository of the folder it runs in. The global
 * setup calls it, and Vitest loads this module in every worker before any test file.
 */
export const dropInheritedGitVariables = () =>
  Object.keys(process.env)
    .filter(isGitVariable)
    .forEach((name) => {
      delete process.env[name];
    });

dropInheritedGitVariables();
