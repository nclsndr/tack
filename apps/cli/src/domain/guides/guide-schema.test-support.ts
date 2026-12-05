import { guideTopics, type GuideTopic } from "./guide-schema.ts";

/** The guides Tack builds from the schemas that validate a `tack.yaml`. */
const builtGuideTopics = ["tack-yaml", "tack-yaml-schema"] as const;

/** Reports whether Tack builds `topic` from its schemas, rather than reading a skill reference. */
const isBuiltGuideTopic = (topic: GuideTopic): topic is (typeof builtGuideTopics)[number] =>
  builtGuideTopics.some((built) => built === topic);

/** The guides that are a reference file of the built-in `use-tack` skill. */
export const referenceGuideTopics = guideTopics.filter(
  (topic): topic is Exclude<GuideTopic, (typeof builtGuideTopics)[number]> =>
    isBuiltGuideTopic(topic) === false,
);
