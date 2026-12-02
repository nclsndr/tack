import { Option } from "effect";
import { type docsIcons, type ExtensionView, type ViewKit } from "@tackup/definitions";

/** The `docs icons` view, over the core's view kit. */
export const docsIconsViews = (kit: ViewKit) => {
  const { cell, factRows, frameView, withoutPayload } = kit;

  /** The matching docs icons under their category, an old Lucide name beside its current one. */
  const docsIconsView: ExtensionView<typeof docsIcons> = (envelope, { result }, style) => {
    if (envelope.result === null) return withoutPayload(envelope, style);
    if (Option.isNone(result) === true) return undefined;
    const lookup = result.value;
    return frameView(envelope, style, {
      body: [
        factRows(
          [
            ["Lucide", [cell(lookup.lucideVersion)]],
            ["Matches", [cell(String(lookup.count))]],
          ],
          style,
        ),
        lookup.categories.flatMap(({ category, icons }) => [
          category,
          ...icons.map(
            ({ name, alias }) => `  ${name}${alias === undefined ? "" : ` (was ${alias})`}`,
          ),
        ]),
      ],
    });
  };
  return { docsIconsView };
};
