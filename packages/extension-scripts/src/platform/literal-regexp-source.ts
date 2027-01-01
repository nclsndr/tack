/** The regular expression source that matches a text exactly as written. */
export const literalRegExpSource = (text: string) =>
  text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
