import { extname } from "node:path";
import type { Root, RootContent } from "mdast";
import { authoredTree } from "../parsed-source.ts";
import { isElement, literal, type Element } from "./elements.ts";
import { authorComponentNames, calloutLabels, type AuthorComponentName } from "./kinds.ts";
import { named, optionsOf, pageQuestions } from "./questions.ts";

/** A misused author component of one document, by file and line. */
export type ComponentFinding = {
  readonly path: string;
  readonly line: number;
  readonly component: AuthorComponentName;
  readonly message: string;
};

/** What the component check found in one document: how many author components, and the misuses. */
export type ComponentCheck = {
  readonly components: number;
  readonly findings: readonly ComponentFinding[];
};

const authored: ReadonlySet<string> = new Set(authorComponentNames);
const kinds = Object.keys(calloutLabels);

/** The author components under `node`, each with whether it sits directly in a `Tabs`. */
function elements(node: Root | RootContent, inTabs: boolean): readonly [Element, boolean][] {
  const own: readonly [Element, boolean][] =
    isElement(node) && node.name !== null && authored.has(node.name) ? [[node, inTabs]] : [];
  // MDX wraps a line of elements in a paragraph, so a Tab can sit in one inside its Tabs.
  const nested = (isElement(node) && node.name === "Tabs") || (inTabs && node.type === "paragraph");
  return [
    ...own,
    ...("children" in node ? node.children.flatMap((child) => elements(child, nested)) : []),
  ];
}

/** The `Tab` children of a `Tabs`, also when MDX wrapped them in a paragraph. */
const tabsOf = (tabs: Element): readonly Element[] =>
  tabs.children.flatMap((child): readonly Element[] =>
    isElement(child) && child.name === "Tab"
      ? [child]
      : "children" in child
        ? child.children.flatMap((inner) =>
            isElement(inner) && inner.name === "Tab" ? [inner] : [],
          )
        : [],
  );

/**
 * The component check of one document: every `Callout`, `Tabs`, `Tab`, `Term`, `Question` and
 * `Option` of its MDX, and each one used so the reader cannot show it as meant. It reads nothing from disk, and reads the
 * document's shared tree, so a document the corpus already loaded is not parsed again. A `.md`
 * document renders no components.
 *
 * @param path - The document's path; its extension says whether it is MDX.
 */
export function checkDocumentComponents(source: string, path: string): ComponentCheck {
  if (extname(path) !== ".mdx") return { components: 0, findings: [] };
  const found = elements(authoredTree(path, source), false);
  const findings = found.flatMap(([element, inTabs]): readonly ComponentFinding[] => {
    const line = element.position?.start.line ?? 0;
    const finding = (component: ComponentFinding["component"], message: string) => [
      { path, line, component, message },
    ];
    switch (element.name) {
      case "Callout": {
        const kind = literal(element, "kind");
        return kind === undefined || kinds.includes(kind)
          ? []
          : finding("Callout", `Callout kind "${kind}" is not one of ${kinds.join(", ")}`);
      }
      case "Tabs":
        return tabsOf(element).length < 2
          ? finding("Tabs", "Tabs needs at least two Tab children; one alternative is just content")
          : [];
      case "Term":
        return (literal(element, "title") ?? "") === ""
          ? finding("Term", 'a Term needs its definition, such as title="A folder Tack reads"')
          : [];
      case "Question":
      case "Option":
        // Checked below, with the page's whole question set.
        return [];
      default: {
        if (inTabs === false) return finding("Tab", "a Tab only works inside Tabs");
        const label = literal(element, "label") ?? "";
        return label === "" ? finding("Tab", 'a Tab needs a label, such as label="macOS"') : [];
      }
    }
  });
  const duplicates = found.flatMap(([element]): readonly ComponentFinding[] => {
    if (element.name !== "Tabs") return [];
    const labelled = tabsOf(element).flatMap((tab) => {
      const label = literal(tab, "label");
      return label === undefined || label === "" ? [] : [{ tab, label }];
    });
    return labelled.flatMap(({ tab, label }, index) =>
      labelled.findIndex((other) => other.label === label) === index
        ? []
        : [
            {
              path,
              line: tab.position?.start.line ?? 0,
              component: "Tab" as const,
              message: `Tab label "${label}" is used twice in the same Tabs`,
            },
          ],
    );
  });
  return {
    components: found.length,
    findings: [...findings, ...duplicates, ...questionFindings(source, path, found)].toSorted(
      (left, right) => left.line - right.line,
    ),
  };
}

const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * The misuses of the page's question set: a question needs a unique slug `id` and a `title`, and
 * either no option (a free answer) or at least two, each with a unique `value`; a single-choice
 * question recommends at most one; an `Option` stands directly inside a `Question`, and a `Question`
 * inside no other.
 */
function questionFindings(
  source: string,
  path: string,
  found: readonly (readonly [Element, boolean])[],
): readonly ComponentFinding[] {
  const finding = (line: number, component: AuthorComponentName, message: string) => [
    { path, line, component, message },
  ];
  const asked = found.flatMap(([element]) => (element.name === "Question" ? [element] : []));
  const owned = new Set(asked.flatMap(optionsOf));
  const inside = new Set(asked.flatMap((question) => named(question, "Option")));
  const strays = found.flatMap(([element]) =>
    element.name === "Option" && owned.has(element) === false
      ? finding(
          element.position?.start.line ?? 0,
          "Option",
          inside.has(element) === true
            ? "an Option goes directly in its Question, on a line of its own"
            : "an Option only works inside a Question",
        )
      : [],
  );
  const nested = asked.flatMap((question) =>
    asked.some((other) => other !== question && named(other, "Question").includes(question))
      ? finding(
          question.position?.start.line ?? 0,
          "Question",
          "a Question does not go inside another Question",
        )
      : [],
  );
  const questions = pageQuestions(source, path);
  const misused = questions.flatMap((question, index) => {
    const { line } = question;
    const values = question.options.map((option) => option.value);
    const recommended = question.options.filter((option) => option.recommended === true);
    return [
      ...(slug.test(question.id) === false
        ? finding(line, "Question", 'a Question needs a slug id, such as id="storage"')
        : questions.findIndex((other) => other.id === question.id) === index
          ? []
          : finding(line, "Question", `Question id "${question.id}" is used twice on the page`)),
      ...(question.title === ""
        ? finding(
            line,
            "Question",
            'a Question needs its title, such as title="Where do batches live?"',
          )
        : []),
      ...(asked[index] !== undefined && named(asked[index], "Option").length === 1
        ? finding(line, "Question", "a Question needs no Option (a free answer) or at least two")
        : []),
      ...(values.includes("") === true
        ? finding(line, "Option", 'every Option needs a value, such as value="state"')
        : values.some((value, at) => values.indexOf(value) !== at) === true
          ? finding(line, "Option", `Question "${question.id}" uses an Option value twice`)
          : []),
      ...(question.multiple === false && recommended.length > 1
        ? finding(line, "Question", "a single-choice Question recommends at most one Option")
        : []),
    ];
  });
  return [...strays, ...nested, ...misused];
}
