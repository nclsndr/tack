/** The text of a thrown value: an error's message, or the value itself as text. */
export const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
