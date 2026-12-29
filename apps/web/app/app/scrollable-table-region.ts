import { createElement, type ReactElement, type ReactNode } from "react";

/**
 * Accessible wrapper for Coss tables that overflow horizontally.
 * The scrollable container must be keyboard-focusable (axe
 * scrollable-region-focusable) without reimplementing a UI primitive.
 */
export function scrollableTableRegion(label: string): ReactElement {
  return createElement("section", { "aria-label": label, tabIndex: 0 });
}

export function ScrollableContentRegion({
  label,
  className,
  children,
}: {
  label: string;
  className: string;
  children: ReactNode;
}): ReactElement {
  return createElement("section", {
    "aria-label": label,
    className,
    tabIndex: 0,
    children,
  });
}
