/**
 * Prints the notes of a GitHub Release, from the commit titles since the tag before it.
 *
 * Usage: bun scripts/release/notes.command.ts <tag>
 */
import { titlesSinceLastTag } from "./history.ts";
import { releaseNotes } from "./notes.ts";

const [tag] = process.argv.slice(2);
if (tag === undefined) throw new Error("Usage: bun scripts/release/notes.command.ts <tag>");
process.stdout.write(releaseNotes(titlesSinceLastTag(tag)));
