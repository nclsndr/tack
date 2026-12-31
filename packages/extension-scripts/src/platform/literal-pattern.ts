/** The regular expression source that matches a text exactly as written. */
export const literalPattern = (text: string) =>
  text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
