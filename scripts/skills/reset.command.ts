#!/usr/bin/env bun
// Removes the links `bun run ai:init` made: `bun run ai:reset`.
import { join } from "node:path";
import { checkout } from "../shared/checkout.ts";
import { skillFolders, unlinkSkills } from "./links.ts";

const source = join(checkout, ".ai/skills");
const removed = skillFolders.reduce((total, folder) => {
  const count = unlinkSkills(join(checkout, folder), source);
  console.log(`Reset ${folder} removed=${count}`);
  return total + count;
}, 0);
console.log(`Done. removed=${removed}`);
