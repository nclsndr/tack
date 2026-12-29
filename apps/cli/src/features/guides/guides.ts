import { extensionOfBuiltinSource, type ExtensionId } from "@tackup/definitions";
import { Effect, FileSystem, Path, Schema } from "effect";
import { constFalse } from "effect/Function";
import { guideTopics, type GuideTopic } from "../../domain/guides/guide-schema.ts";
import { Source } from "../sources/source.ts";
import { tackYamlGuide, tackYamlSchemaGuide } from "./tack-yaml-guide.ts";

/** The running Tack cannot read one of its own guides: its installation is incomplete. */
export class GuideUnreadableError extends Schema.TaggedError<GuideUnreadableError>()(
  "GuideUnreadableError",
  {
    /** The file the guide was read from, or the folder it was looked for in. */
    path: Schema.String,
    message: Schema.String,
  },
) {}

/** Reports whether `topic` names one of the guides. */
export const isGuideTopic = (topic: string): topic is GuideTopic =>
  guideTopics.some((known) => known === topic);

/**
 * Puts each section before the guide's last line when that line names the next guide to run, and
 * after the guide otherwise.
 */
const withSections = (markdown: string, sections: ReadonlyArray<string>) => {
  if (sections.length === 0) return markdown;
  const lines = markdown.trimEnd().split("\n");
  const last = lines.at(-1) ?? "";
  const added = sections.map((section) => section.trimEnd()).join("\n\n");
  return last.startsWith("Next:")
    ? `${lines.slice(0, -1).join("\n").trimEnd()}\n\n${added}\n\n${last}\n`
    : `${markdown.trimEnd()}\n\n${added}\n`;
};

/**
 * Reads one guide from the running version's built-in `use-tack` skill, where the skill's agents
 * read it too, or builds `tack-yaml` and `tack-yaml-schema` from the schemas that validate a
 * `tack.yaml`. Each enabled extension that has a section for the guide, in the `guides` folder of
 * its built-in source, adds it. It reads no Tack state and writes nothing.
 */
export const readGuide = Effect.fn("guides.readGuide")(function* (
  topic: GuideTopic,
  enabled: ReadonlyArray<ExtensionId>,
) {
  if (topic === "tack-yaml") return tackYamlGuide(enabled);
  if (topic === "tack-yaml-schema") return tackYamlSchemaGuide(enabled);
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const relative = path.join("skills", "use-tack", "references", `${topic}.md`);
  const [builtIns, ...extensionBuiltIns] = yield* (yield* Source).builtInSources;
  if (builtIns === undefined)
    return yield* new GuideUnreadableError({
      path: relative,
      message: "This Tack has no built-in source to read its guides from.",
    });
  const read = (file: string) =>
    fileSystem
      .readFileString(file)
      .pipe(
        Effect.mapError(
          (cause) => new GuideUnreadableError({ path: file, message: cause.message }),
        ),
      );
  const markdown = yield* read(path.join(builtIns.canonicalPath, relative));
  const sections = yield* Effect.forEach(
    extensionBuiltIns.filter((source) => {
      const extension = extensionOfBuiltinSource(source.id);
      return extension !== undefined && enabled.includes(extension);
    }),
    (source) => {
      const file = path.join(source.canonicalPath, "guides", `${topic}.md`);
      return fileSystem.exists(file).pipe(
        Effect.orElseSucceed(constFalse),
        Effect.flatMap((exists) =>
          exists ? read(file).pipe(Effect.map((text) => [text])) : Effect.succeed([]),
        ),
      );
    },
  );
  return withSections(markdown, sections.flat());
});

/** Every guide, in order, by the title of its first line: the guide's `#` heading. */
export const listGuides = (enabled: ReadonlyArray<ExtensionId>) =>
  Effect.forEach(guideTopics, (topic) =>
    readGuide(topic, enabled).pipe(
      Effect.map((markdown) => ({
        topic,
        title: markdown.replace(/\n[\s\S]*$/, "").replace(/^#\s+/, ""),
      })),
    ),
  );
