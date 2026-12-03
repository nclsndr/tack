import { createContext } from "react";

/**
 * Opens the comment composer on what an element belongs to: its figure, or its authored block;
 * absent outside review mode. It stands alone, without icons, because figures also load outside the
 * browser.
 */
export const CommentOn = createContext<((element: HTMLElement) => void) | undefined>(undefined);
