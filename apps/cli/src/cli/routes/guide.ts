import { Effect } from "effect";
import { guideTopics } from "../../domain/guides/guide-schema.ts";
import {
  GuideUnreadableError,
  isGuideTopic,
  listGuides,
  readGuide,
} from "../../features/guides/guides.ts";
import { withToolLines } from "../../domain/tools/tools.ts";
import { switchedOnTools } from "../../features/tools/switched-on.ts";
import { currentVersionReport } from "../../version.ts";
import { invocation } from "../envelope/command-line.ts";
import { resultOutcome } from "../envelope/outcomes.ts";
import type { PublicOutcome } from "../envelope/public-outcome.ts";
import type { RoutesFor } from "./route.ts";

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

/**
 * The guides of the running Tack. They need no HOME and no state, so they work before setup; a
 * state, when there is one, leaves out the lines that teach a switched-off tool.
 */
export const guideRoutes: RoutesFor<"guide"> = {
  guide: {
    needsHome: false,
    stateOptional: true,
    run: ({ topic }, stateOptions) => {
      if (topic !== undefined && isGuideTopic(topic) === false)
        return Effect.succeed(unknownTopic(topic));
      const outcome =
        topic === undefined
          ? listGuides.pipe(Effect.map((guides) => resultOutcome({ kind: "guide-index", guides })))
          : Effect.all([readGuide(topic), switchedOnTools(stateOptions)]).pipe(
              Effect.map(([markdown, tools]) =>
                resultOutcome({
                  kind: "guide",
                  topic,
                  version: currentVersionReport().stamp,
                  markdown: withToolLines(markdown, tools),
                }),
              ),
            );
      return outcome.pipe(
        Effect.catchTag("GuideUnreadableError", (error) => Effect.succeed(unreadable(error))),
      );
    },
  },
};
