/**
 * The reader's marks in the Performance timeline: `tack:delta` when a saved change arrives,
 * `tack:registry` when a hot update publishes the pages, and `tack:commit` once the shell has
 * rendered it, so a profile shows how long each step takes.
 */

/** Marks a step of an update in the Performance timeline, keeping only recent ones. */
export function mark(name: string): void {
  if (performance.getEntriesByType("mark").length > 200) performance.clearMarks();
  performance.mark(name);
}
