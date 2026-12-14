import type { ValConfig } from "@valbuild/core";
import { VERSION as UI_VERSION } from "@valbuild/ui";
import type { ValPageDraft } from "../ValPageDraft";
import { VERSION } from "../version";
import { VAL_PAGE_ELEMENT_ID, type ValPageState } from "../valPageState";
import type { ValAstroContext } from "./context";
import { hasValEnableCookie } from "./valDraftMode";

/**
 * What a page says to Val's script in the browser, as HTML for the page's
 * `<head>` (or anywhere in it): `<Fragment set:html={valHead(Astro, ...)} />`.
 *
 * For a visitor this is the EMPTY string, and `startVal()` in the browser
 * then does nothing - no request, no code loaded. Only a browser where Val
 * is turned on (an editor's, after `/api/val/enable`, or the Studio's
 * preview frame) gets the page's state, and with it the editing tools.
 *
 * @example
 * ```astro
 * ---
 * // src/layouts/Layout.astro
 * import { valHead } from "@valbuild/astro/server";
 * import { fetchValDraft } from "../val/val.server";
 * import { config } from "../../val.config";
 * const val = valHead(Astro, { config, draft: await fetchValDraft(Astro) });
 * ---
 * <html>
 *   <head><Fragment set:html={val} /></head>
 *   <body>
 *     <slot />
 *     <script>
 *       import { startVal } from "@valbuild/astro/client";
 *       startVal();
 *     </script>
 *   </body>
 * </html>
 * ```
 */
export function valHead(
  context: ValAstroContext,
  options: { config: ValConfig; draft?: ValPageDraft },
): string {
  const draft = options.draft ?? {
    draftMode: false,
    holds: [],
    holdsVersions: {},
  };
  if (!draft.draftMode && !hasValEnableCookie(context)) {
    return "";
  }
  const state: ValPageState = {
    config: options.config,
    draft,
    uiVersion: UI_VERSION ?? null,
    version: VERSION,
  };
  return `<script type="application/json" id="${VAL_PAGE_ELEMENT_ID}">${jsonForScript(state)}</script>`;
}

/**
 * JSON that is safe inside a `<script>` element: the content of one ends at
 * the first `</script`, wherever in a string that is, and content is written
 * by editors.
 */
export function jsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
