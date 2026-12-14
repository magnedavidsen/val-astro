import type { ValModules } from "@valbuild/core";
import { VAL_PAGE_ELEMENT_ID, type ValPageState } from "../valPageState";

/**
 * Start Val on a page: call it from a `<script>` in the layout your pages
 * share.
 *
 * For a visitor this finds nothing and does nothing - `valHead` wrote
 * nothing for them. This module is all a visitor downloads of Val, which is
 * why it imports nothing but types. For a browser with Val turned on it loads
 * the editing tools: inside the Studio's preview, the bridge that tells the
 * Studio what is on the page; on the site itself, Val's menu.
 *
 * @example
 * ```astro
 * <script>
 *   import { startVal } from "@valbuild/astro/client";
 *   startVal();
 * </script>
 * ```
 */
export function startVal(): void {
  const state = readPageState();
  if (state === null) {
    return;
  }
  import("../bridge").then(
    ({ startValPage }) => startValPage(state),
    () => {
      // Nothing to do about it here, and not worth breaking the page for:
      // the page is the site, with or without its editing tools.
    },
  );
}

function readPageState(): ValPageState | null {
  const element = document.getElementById(VAL_PAGE_ELEMENT_ID);
  if (element === null || element.textContent === null) {
    return null;
  }
  try {
    const state: ValPageState = JSON.parse(element.textContent);
    return typeof state === "object" && state !== null ? state : null;
  } catch {
    return null;
  }
}

declare global {
  interface Window {
    __VAL_MODULES__?: ValModules;
  }
}

/**
 * Give the Studio the project's content modules: call it from a `<script>` on
 * the Studio's page (`src/pages/val/[...path].astro`), with the default
 * export of `val.modules.ts`.
 */
export function registerValModules(modules: ValModules): void {
  window.__VAL_MODULES__ = modules;
  window.dispatchEvent(new CustomEvent("val-modules-updated"));
}
