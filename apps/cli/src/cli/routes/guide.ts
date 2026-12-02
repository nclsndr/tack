import { Effect } from "effect";
import { guideTopics } from "../../domain/guides/guide-schema.ts";
import {
  GuideUnreadableError,
  isGuideTopic,
  listGuides,
  readGuide,
} from "../../features/guides/guides.ts";
import { currentVersionReport } from "../../version.ts";
import { invocation } from "../envelope/command-line.ts";
import { resultOutcome } from "../envelope/outcomes.ts";
import type { PublicOutcome } from "../envelope/public-outcome.ts";
import { EnabledExtensions } from "../commands/enabled-extensions.ts";
import { guide } from "../commands/guide.ts";
import { renderGuide } from "../human/guide.ts";
import { implement } from "./route.ts";

/** A topic that names no guide: the outcome lists the ones there are and how to see them. */
const unknownTopic = (topic: string): PublicOutcome => ({
  classification: "invalid-invocation",
  diagnostics: [
    {
      code: "guide-topic-unknown",
      severity: "error",
      message: `Tack has no guide named "${topic}". The guides are ${guideTopics.join(", ")}.`,
      details: { topic, topics: [...guideTopics] },
    },
  ],
  next: [invocation("guide")],
});

/** A guide file the running Tack cannot read: its installation lost a file it ships. */
const unreadable = (error: GuideUnreadableError): PublicOutcome => ({
  classification: "internal",
  diagnostics: [
    {
      code: "guide-unreadable",
      severity: "error",
      message: `Tack cannot read its guide: ${error.message}. Reinstall Tack, then run tack init.`,
      details: { path: error.path },
    },
  ],
});

/** `tack guide`: the guides of the running Tack. They need no HOME and no state. */
export const guideCommand = implement(guide, {
  stateless: true,
  view: renderGuide,
  run: ({ topic }) => {
    if (topic !== undefined && isGuideTopic(topic) === false)
      return Effect.succeed(unknownTopic(topic));
    const outcome = Effect.flatMap(EnabledExtensions, (enabledSet) => {
      const enabled = [...enabledSet];
      return topic === undefined
        ? listGuides(enabled).pipe(
            Effect.map((guides) => resultOutcome({ kind: "guide-index", guides })),
          )
        : readGuide(topic, enabled).pipe(
            Effect.map((markdown) =>
              resultOutcome({
                kind: "guide",
                topic,
                version: currentVersionReport().stamp,
                markdown,
              }),
            ),
          );
    });
    return outcome.pipe(
      Effect.catchTag("GuideUnreadableError", (error) => Effect.succeed(unreadable(error))),
    );
  },
});
