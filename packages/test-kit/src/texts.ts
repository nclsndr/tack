/** How a {@link scriptText} differs from the default: no declarations before `run`. */
export type ScriptTextOptions = {
  /** Properties of the definition before `run`, such as `secrets: ["TOKEN"],`, each ending in a comma. */
  readonly declarations?: string;
};

/**
 * The text of a script on the script API, importing it as `@tackup/cli`: `body` is the body of its
 * async `run`, with `context` in scope.
 */
export const scriptText = (body: string, options: ScriptTextOptions = {}) =>
  `import { defineScript } from "@tackup/cli"; export default defineScript({ ${options.declarations ?? ""} run: async (context) => { ${body} } });`;
