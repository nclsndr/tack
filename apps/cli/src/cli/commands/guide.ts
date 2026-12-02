import { defineCommand } from "@tackup/definitions";
import { Effect, Option } from "effect";
import { Argument } from "effect/cli";
import { GuideIndexSchema, GuideSchema, guideTopics } from "../../domain/guides/guide-schema.ts";
import { Schema } from "effect";

/** `tack guide`: prints a built-in guide for agents, or lists them; it reads no state. */
export const guide = defineCommand({
  tag: "guide",
  owner: "core",
  grammar: {
    topic: Argument.String("topic").pipe(
      Argument.withDescription(`The guide to print: ${guideTopics.join(", ")}`),
      Argument.optional,
    ),
  },
  decode: ({ topic }) => Effect.succeed(Option.isSome(topic) ? { topic: topic.value } : {}),
  operands: { topic: "guides" },
  writes: "nothing",
  payloads: { result: Schema.Union([GuideIndexSchema, GuideSchema]) },
  help: {
    row: {
      group: "set-up",
      usage: "guide [<topic>]",
      summary: "print a guide for agents, such as onboarding; bare, list them",
    },
    description:
      "Print a guide of the running Tack for an agent to follow, such as the onboarding guide for setting up a machine. Without a topic, list the guides. It needs no state and writes nothing",
    examples: [{ command: "tack guide onboarding" }, { command: "tack guide" }],
  },
});
