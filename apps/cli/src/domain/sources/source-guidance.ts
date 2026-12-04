import type { SourceWarning } from "./source-inspection.ts";
import type { SourceDeclaration } from "./source-schema.ts";

/** The characters a source description holds before `tack source check` warns: about one sentence. */
export const sourceDescriptionLimit = 200;

/** The UTF-8 bytes of guidance bodies, all entries of one source together, that a sources skill inlines. */
export const guidanceBodyLimit = 2048;

/** The UTF-8 size of `text`, the size an agent reads. */
export const byteLength = (text: string) => new TextEncoder().encode(text).length;

/** One source's guidance, as its declaration holds it. */
export type Guidance = NonNullable<SourceDeclaration["guidance"]>;

/** The UTF-8 bytes of every body of a source's guidance together. */
const bodyBytes = (guidance: Guidance) =>
  guidance.reduce((total, entry) => total + byteLength(entry.body), 0);

/**
 * Whether the sources skill inlines this guidance's bodies, or keeps each `when` line and points
 * to the `tack.yaml` for the bodies.
 */
export const inlinesGuidance = (guidance: Guidance) => bodyBytes(guidance) <= guidanceBodyLimit;

/**
 * The heads-ups about a declaration's description and guidance. Each leaves the source healthy:
 * the skill still lists a long description, and points to the `tack.yaml` for bodies it cannot
 * inline. The guidance warning names the size of each entry, so an author sees which to shorten.
 */
export const declarationWarnings = (
  declaration: Pick<SourceDeclaration, "description" | "guidance">,
): ReadonlyArray<SourceWarning> => [
  ...(declaration.description !== undefined &&
  declaration.description.length > sourceDescriptionLimit
    ? [
        {
          code: "source-description-long" as const,
          field: "description",
          message: `The description has ${declaration.description.length} characters; keep it to one sentence of at most ${sourceDescriptionLimit} characters, which names what the source holds.`,
        },
      ]
    : []),
  ...(declaration.guidance !== undefined && inlinesGuidance(declaration.guidance) === false
    ? [
        {
          code: "source-guidance-long" as const,
          field: "guidance",
          message: `The guidance bodies have ${bodyBytes(declaration.guidance)} bytes in all (${declaration.guidance
            .map((entry, index) => `guidance[${index}]: ${byteLength(entry.body)}`)
            .join(
              ", ",
            )}), over the ${guidanceBodyLimit} that the tack-sources skill inlines. The skill keeps each when line and points agents to this tack.yaml for the bodies: shorten them to inline them.`,
        },
      ]
    : []),
];
