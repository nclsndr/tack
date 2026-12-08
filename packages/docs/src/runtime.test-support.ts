import { createElement, type ComponentProps } from "react";
import { ReaderLayout } from "./runtime.tsx";

type LayoutProps = ComponentProps<typeof ReaderLayout>;

/**
 * `ReaderLayout` as the shell renders it, with a revision handler that does nothing and a fixed
 * page revision unless the test passes its own.
 */
export const readerLayout = (
  props: Omit<LayoutProps, "onRevision" | "pageGeneration"> &
    Partial<Pick<LayoutProps, "onRevision" | "pageGeneration">>,
) => createElement(ReaderLayout, { onRevision: () => undefined, pageGeneration: "page", ...props });
