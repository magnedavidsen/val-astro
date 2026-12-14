import {
  DEFAULT_CANVAS_SELECTION,
  DEFAULT_CANVAS_SELECTION_SOFT,
  EMPTY_TEXT_RULES,
  VAL_CANVAS_SELECTION_PROPERTY,
  VAL_COMPONENT_ATTRIBUTE,
  VAL_COMPONENT_DRAGGING_ATTRIBUTE,
} from "@valbuild/shared/client";

/*
 * Ported from `packages/tanstack/src/ValCanvasBridge.tsx` (the `<style>` it
 * renders, and `highlightRule`). See `startCanvasBridge.ts`.
 */

/** On the `<style>` the bridge adds, so it can be told from the page's own. */
export const OUTLINES_ATTRIBUTE = "data-val-canvas-outlines";

/**
 * The outlines, as a stylesheet rather than as injected elements.
 *
 * A style rule cannot disturb the page's layout, which an absolutely
 * positioned box on top of it eventually would -- and the whole value of
 * showing the real page is that it is laid out the way the customer built
 * it. `outline` rather than `border` for the same reason: outlines do not
 * take up space.
 */
export type Outlines = {
  /** Whether every field is outlined, and an emptied text given room. */
  setPicking(picking: boolean): void;
  /** The colours, as the Studio's `theme` says. */
  setColors(colors: { selection: string; selectionSoft: string }): void;
  /** The one field the Studio is on, or `null` for none. */
  setHighlighted(path: string | null): void;
  /** The colour of a highlight and of the element under the pointer. */
  selection(): string;
  /** Take the stylesheet off the page. */
  remove(): void;
};

export function createOutlines(doc: Document): Outlines {
  /*
   * The colours Val outlines its content in, until the studio says
   * otherwise. Not the `--bg-page-selection` tokens they mirror: this runs
   * inside the customer's page, which has none of Val's stylesheet, so the
   * studio SENDS them (`theme`). The defaults come from
   * `@valbuild/shared/client`, where a test holds them equal to the
   * stylesheet.
   */
  let colors = {
    selection: DEFAULT_CANVAS_SELECTION,
    selectionSoft: DEFAULT_CANVAS_SELECTION_SOFT,
  };
  let picking = false;
  let highlighted: string | null = null;
  const style = doc.createElement("style");
  style.setAttribute(OUTLINES_ATTRIBUTE, "");
  const write = () => {
    // `textContent`, and colours `isValCanvasStudioMessage` has held to a
    // hex or an `rgba()`: nothing a message carries can end the element.
    style.textContent = [
      `:root { ${VAL_CANVAS_SELECTION_PROPERTY}: ${colors.selection}; }`,
      // Not around a component's item: its controls outline it, and two
      // boxes on one element is one too many. The conditions are in
      // `:where()`, which counts for nothing: this rule must stay as weak
      // as `[data-val-path]` alone, or it beats the outline of the field
      // the Studio is on (`highlightRule`, below) and that field looks
      // like every other one while Select is on.
      picking
        ? `:where(:root:not([${VAL_COMPONENT_DRAGGING_ATTRIBUTE}])) [data-val-path]:where(:not([${VAL_COMPONENT_ATTRIBUTE}])) { outline: 1px solid ${colors.selectionSoft}; outline-offset: 1px; cursor: pointer; }
:where(:root:not([${VAL_COMPONENT_DRAGGING_ATTRIBUTE}])) [data-val-path]:where(:not([${VAL_COMPONENT_ATTRIBUTE}])):hover { outline: 2px solid ${colors.selection}; }`
        : "",
      // The one rule here that moves the page, and only while Select is
      // on: an emptied text's line of room, without which it cannot be
      // pointed at. See `emptyTextFields.ts` for why, and how narrowly.
      picking ? EMPTY_TEXT_RULES : "",
      highlighted ? highlightRule(highlighted, colors.selection) : "",
    ]
      .filter(Boolean)
      .join("\n");
  };
  write();
  (doc.head ?? doc.documentElement).appendChild(style);
  return {
    setPicking(next) {
      picking = next;
      write();
    },
    setColors(next) {
      colors = next;
      write();
    },
    setHighlighted(path) {
      highlighted = path;
      write();
    },
    selection: () => colors.selection,
    remove: () => style.remove(),
  };
}

/**
 * A rule that outlines exactly the elements carrying `path`.
 *
 * The attribute holds a comma-separated list, so this cannot be one `=`
 * comparison; and it cannot be a `*=` substring test either, because a path is
 * a prefix of every path below it. `?p="/blogs/blog1"` is contained in
 * `?p="/blogs/blog1"."title"`, so a substring test on the route would outline
 * every field on the page.
 *
 * Four selectors instead: the whole attribute, the first item, the last item,
 * and one in the middle. Between them they match the path as a complete list
 * item and nothing else. The path is written as a CSS string (it contains
 * quotes, which would otherwise close the selector early).
 */
function highlightRule(path: string, selection: string): string {
  const value = JSON.stringify(path);
  const inner = JSON.stringify(`,${path},`);
  const first = JSON.stringify(`${path},`);
  const last = JSON.stringify(`,${path}`);
  const selectors = [
    `[data-val-path=${value}]`,
    `[data-val-path^=${first}]`,
    `[data-val-path$=${last}]`,
    `[data-val-path*=${inner}]`,
  ].join(",\n");
  return `${selectors} { outline: 2px solid ${selection}; outline-offset: 1px; }`;
}
