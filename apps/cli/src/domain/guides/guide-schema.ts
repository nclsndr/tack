import { Schema } from "effect";

/**
 * The guides `tack guide` prints, in the order it lists them. Each but `tack-yaml` and
 * `tack-yaml-schema` is the reference of the same name in the built-in `use-tack` skill, so the
 * skill and the command read one file; those two are built from the schemas that validate a
 * `tack.yaml`. A guide prints in under 8,000 characters, where agent tools start to cut a result:
 * a longer one is split into parts, and the larger skill references are not guides.
 */
export const guideTopics = [
  "onboarding",
  "onboarding-2",
  "onboarding-3",
  "agent-instructions",
  "day-two",
  "tack-yaml",
  "tack-yaml-schema",
] as const;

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

/** The name of one guide, as `tack guide <topic>` takes it. */
export type GuideTopic = (typeof guideTopics)[number];

const GuideTopicSchema = Schema.Literals(guideTopics);

/** `tack guide <topic>`: one guide as the running version ships it. */
export const GuideSchema = Schema.Struct({
  kind: Schema.Literal("guide"),
  topic: GuideTopicSchema,
  version: Schema.String.annotate({ description: "The release stamp of the running Tack." }),
  markdown: Schema.String.annotate({ description: "The guide's Markdown, byte for byte." }),
});

/** `tack guide`: every guide, by the title its first heading gives it. */
export const GuideIndexSchema = Schema.Struct({
  kind: Schema.Literal("guide-index"),
  guides: Schema.Array(Schema.Struct({ topic: GuideTopicSchema, title: Schema.String })),
});

/** The part each part of a split guide hands over to: its last line names it, as its Next does. */
export const guideSequels: Partial<Record<GuideTopic, GuideTopic>> = {
  onboarding: "onboarding-2",
  "onboarding-2": "onboarding-3",
  "tack-yaml": "tack-yaml-schema",
};
