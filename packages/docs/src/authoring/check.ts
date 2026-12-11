import { extname } from "node:path";
import type { Paragraph, Root, RootContent } from "mdast";
import { authoredTree, type ParsedTrees } from "../parsed-source.ts";
import {
  hasSpread,
  isElement,
  isPlainFlag,
  literal,
  namesInExpressions,
  type Element,
} from "./elements.ts";
import { authorComponentNames, calloutLabels, type AuthorComponentName } from "./kinds.ts";
import { nearest, documentQuestions, partsIn, partsOf } from "./questions.ts";

/**
 * A misused author component of one document, by file and line; `import` for an import of an
 * Rspress module the reader does not provide.
 */
export type ComponentFinding = {
  readonly path: string;
  readonly line: number;
  readonly component: AuthorComponentName | "import";
  readonly message: string;
};

/**
 * The Tack component to use for each `@rspress/core/theme` export that has one. `Callout` is the
 * one export the reader provides itself: GitHub alerts and `:::` containers compile to it.
 */
const tackInsteadOf: Readonly<Record<string, string>> = {
  Tabs: "Tabs",
  Tab: "Tab",
  PackageManagerTabs: "Tabs",
  Steps: "Walkthrough",
};

/** Whether a module specifier names one of the Rspress modules the reader leaves out. */
const rspressModule = (specifier: string): "theme" | "runtime" | undefined =>
  (["theme", "runtime"] as const).find(
    (name) =>
      specifier === `@rspress/core/${name}` || specifier.startsWith(`@rspress/core/${name}/`),
  );

/**
 * The imports of Rspress's theme and runtime in one MDX document. The reader is not an Rspress
 * site: it provides `Callout` from `@rspress/core/theme`, and nothing from `@rspress/core/runtime`.
 * Each other name is refused, with the Tack component to use instead when there is one.
 */
function rspressImports(path: string, tree: Root): readonly ComponentFinding[] {
  return tree.children.flatMap((node): readonly ComponentFinding[] => {
    if (node.type !== "mdxjsEsm") return [];
    const line = node.position?.start.line ?? 0;
    return (node.data?.estree?.body ?? []).flatMap((declaration): readonly ComponentFinding[] => {
      if (declaration.type !== "ImportDeclaration") return [];
      const specifier = String(declaration.source.value);
      const module = rspressModule(specifier);
      if (module === undefined) return [];
      const finding = (message: string): ComponentFinding => ({
        path,
        line: declaration.loc?.start.line ?? line,
        component: "import",
        message,
      });
      if (module === "runtime")
        return [
          finding(
            `the reader does not provide "${specifier}": a document cannot use Rspress's router or page data; link documents with Markdown links`,
          ),
        ];
      const names = declaration.specifiers.map((item) =>
        item.type === "ImportSpecifier" && item.imported.type === "Identifier"
          ? item.imported.name
          : undefined,
      );
      if (names.length === 0 || names.includes(undefined))
        return [
          finding(
            `the reader provides only Callout from "${specifier}"; import Tack's components from "@tackup/docs"`,
          ),
        ];
      return names.flatMap((name) => {
        if (name === undefined || name === "Callout") return [];
        const instead = tackInsteadOf[name];
        return [
          finding(
            instead === undefined
              ? `the reader does not provide ${name} from "${specifier}"; use Markdown or a component from "@tackup/docs"`
              : `the reader does not provide ${name} from "${specifier}"; use ${instead} from "@tackup/docs"`,
          ),
        ];
      });
    });
  });
}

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
 * `Option` of its MDX, and each one used so the reader cannot show it as meant, and each import
 * from Rspress's theme or runtime the reader does not provide. It reads nothing from disk, and
 * parses the document once, or not at all when the load's trees hold it. A `.md` document renders
 * no components.
 *
 * @param path - The document's path; its extension says whether it is MDX.
 * @param trees - The trees of the load the document belongs to.
 */
export function checkDocumentComponents(
  source: string,
  path: string,
  trees: ParsedTrees = new Map(),
): ComponentCheck {
  if (extname(path) !== ".mdx") return { components: 0, findings: [] };
  const tree = authoredTree(path, source, trees);
  const found = elements(tree, false);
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
        // Checked below, with the document's whole question set.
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
    findings: [
      ...rspressImports(path, tree),
      ...findings,
      ...duplicates,
      ...questionFindings(source, path, found, tree, trees),
    ].toSorted((left, right) => left.line - right.line),
  };
}

/** Every node of a tree, each before the ones inside it. */
const nodesIn = (node: Root | RootContent): readonly (Root | RootContent)[] => [
  node,
  ...("children" in node ? node.children.flatMap(nodesIn) : []),
];

const paragraphsIn = (node: Root): readonly Paragraph[] =>
  nodesIn(node).flatMap((inner) => (inner.type === "paragraph" ? [inner] : []));

/** The `Option` and `Question` elements at or below a node. */
const partsUnder = (node: RootContent): readonly Element[] =>
  nodesIn(node).flatMap((inner) =>
    isElement(inner) && (inner.name === "Option" || inner.name === "Question") ? [inner] : [],
  );

const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * The misuses of the document's question set: a question needs a unique slug `id` and a `title`, and
 * either no option (a free answer) or at least two, each with a unique `value`; a single-choice
 * question recommends at most one; an `Option`, and a `Question` inside another, stands directly in its
 * `Question`.
 */
function questionFindings(
  source: string,
  path: string,
  found: readonly (readonly [Element, boolean])[],
  tree: Root,
  trees: ParsedTrees,
): readonly ComponentFinding[] {
  const finding = (line: number, component: AuthorComponentName, message: string) => [
    { path, line, component, message },
  ];
  const asked = found.flatMap(([element]) => (element.name === "Question" ? [element] : []));
  const owned = new Set(asked.flatMap(partsOf));
  const inside = new Set(asked.flatMap((question) => question.children.flatMap(partsUnder)));
  const alone = new Set(paragraphsIn(tree).flatMap(partsIn));
  const inSentence = new Set<Element>(
    paragraphsIn(tree).flatMap((paragraph) =>
      paragraph.children.flatMap((child) =>
        isElement(child) && alone.has(child) === false ? [child] : [],
      ),
    ),
  );
  const misplaced = found.flatMap(([element]) => {
    const { name } = element;
    const line = element.position?.start.line ?? 0;
    if (owned.has(element) === true || (name !== "Option" && name !== "Question")) return [];
    if (inside.has(element) === true)
      return finding(
        line,
        name,
        name === "Option"
          ? "an Option goes directly in its Question, with a blank line before and after"
          : "a Question inside another goes directly in it, with a blank line before and after",
      );
    if (name === "Option") return finding(line, name, "an Option only works inside a Question");
    return inSentence.has(element) === true
      ? finding(line, name, "a Question goes on its own, with a blank line before and after")
      : [];
  });
  const unseen = nodesIn(tree).flatMap((node) =>
    [...new Set(namesInExpressions(node))].flatMap((name) =>
      name === "Question"
        ? finding(
            node.position?.start.line ?? 0,
            name,
            "a Question goes in the document itself, not in an expression",
          )
        : name === "Option"
          ? finding(
              node.position?.start.line ?? 0,
              name,
              "an Option goes in the document itself, not in an expression",
            )
          : [],
    ),
  );
  const attributes = found.flatMap(([element]) => {
    const { name } = element;
    if (name !== "Question" && name !== "Option") return [];
    const line = element.position?.start.line ?? 0;
    const choice = name === "Question" ? "multiple" : "recommended";
    return [
      ...(hasSpread(element) === true
        ? finding(
            line,
            name,
            `${name === "Question" ? "a Question" : "an Option"} takes its attributes one by one, not spread`,
          )
        : []),
      ...(isPlainFlag(element, choice) === false
        ? finding(line, name, `${choice} is written alone, or as {true} or {false}`)
        : []),
    ];
  });
  const questions = documentQuestions(source, path, trees);
  const misused = questions.flatMap((question, index) => {
    const { line } = question;
    const values = question.options.map((option) => option.value);
    const recommended = question.options.filter((option) => option.recommended === true);
    return [
      ...(slug.test(question.id) === false
        ? finding(line, "Question", 'a Question needs a slug id, such as id="storage"')
        : questions.findIndex((other) => other.id === question.id) === index
          ? []
          : finding(
              line,
              "Question",
              `Question id "${question.id}" is used twice in the document`,
            )),
      ...(question.title.trim() === ""
        ? finding(
            line,
            "Question",
            'a Question needs its title, such as title="Where do batches live?"',
          )
        : []),
      ...(asked[index] !== undefined && nearest(asked[index], "Option").length === 1
        ? finding(line, "Question", "a Question needs no Option (a free answer) or at least two")
        : []),
      ...(values.includes("") === true
        ? finding(line, "Option", 'every Option needs a value, such as value="state"')
        : values.some((value, at) => values.indexOf(value) !== at) === true
          ? finding(line, "Option", `Question "${question.id}" uses an Option value twice`)
          : []),
      ...question.options.flatMap((option) =>
        option.label === ""
          ? finding(line, "Option", "every Option needs its label, as text inside it")
          : [],
      ),
      ...(question.multiple === false && recommended.length > 1
        ? finding(line, "Question", "a single-choice Question recommends at most one Option")
        : []),
    ];
  });
  return [...misplaced, ...unseen, ...attributes, ...misused];
}
