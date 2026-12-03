#!/usr/bin/env bun
// Links the repository's own skills into the agent folders of this checkout: `bun run ai:init`.
import { join } from "node:path";
import { checkout } from "../shared/checkout.ts";
import { collectSkills, type LinkCounts, linkSkills, skillFolders } from "./links.ts";

const source = join(checkout, ".ai/skills");
const skills = collectSkills(source);
console.log(`Skills: ${skills.map(({ name }) => name).join(", ")}`);
const total = skillFolders.reduce<LinkCounts>(
  (counts, folder) => {
    const linked = linkSkills(join(checkout, folder), source, skills);
    console.log(`Linked ${folder}`);
    return {
      created: counts.created + linked.created,
      updated: counts.updated + linked.updated,
      skipped: counts.skipped + linked.skipped,
      pruned: counts.pruned + linked.pruned,
    };
  },
  { created: 0, updated: 0, skipped: 0, pruned: 0 },
);
console.log(
  `Done. created=${total.created} updated=${total.updated} skipped=${total.skipped} pruned=${total.pruned}`,
);
