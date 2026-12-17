import { tmpdir } from "node:os";

// Vitest starts each worker in the repository, where a Tack run that names no folder finds this
// clone: `project add` would register it and link a test's resources into all its worktrees. The
// temporary folder is in no repository, so the same mistake fails with `repository-cwd-not-in-git`.
process.chdir(tmpdir());
