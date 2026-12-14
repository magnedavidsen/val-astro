import type { RichTextOptions } from "@valbuild/core";
import { ValRichText } from "@valbuild/react/internal";
import type { RichText } from "@valbuild/react/stega";
import { type ComponentProps, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/**
 * A rich text as HTML, for a page to print with `set:html`.
 *
 * This is `<ValRichText>` - the component the React bindings render rich text
 * with - rendered on the server: the same elements, the same `theme` of class
 * names per element, and the same marks that make each block editable in the
 * Studio. No React reaches the browser.
 *
 * @example
 * ```astro
 * ---
 * import { renderValRichText } from "@valbuild/astro/server";
 * const page = await fetchValRoute(Astro, pageVal);
 * ---
 * <article set:html={renderValRichText(page.body, { theme: { h2: "title" } })} />
 * ```
 */
export function renderValRichText<O extends RichTextOptions>(
  content: RichText<O>,
  options?: Pick<
    ComponentProps<typeof ValRichText<O>>,
    "className" | "style" | "theme"
  >,
): string {
  return renderToStaticMarkup(
    createElement(ValRichText<O>, { ...options, content }),
  );
}
