import { commandPathOf } from "@tackup/definitions";
import { commandSpecs } from "../commands/command-specs.ts";
import { operationMapFor } from "./help-map.ts";

/** The operation map with every extension on. */
export const operationMap = operationMapFor(
  new Set(commandSpecs.map((spec) => commandPathOf(spec.tag, spec.path)[0] ?? "")),
);
