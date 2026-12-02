import { previewApply } from "@tackup/definitions";

export { MutationModeSchema, type MutationMode } from "@tackup/definitions";

/** Apply flag shared by mutating command families. */
export const applyFlag = previewApply.apply;
