import {
  isValCanvasFrame,
  VAL_CONFIG_SESSION_STORAGE_KEY,
} from "@valbuild/shared/client";
import type { ValPageState } from "../valPageState";
import { startCanvasBridge } from "./startCanvasBridge";
import { startOverlay } from "./startOverlay";
import { watchStega } from "./tagStega";

/**
 * Start Val's editing tools on a page: what `startVal()` loads, once it has
 * found that the server wrote a state for this browser.
 *
 * Two places a page can be, and one tool for each. In the Studio's preview
 * frame the page REPORTS itself - where its content is, what was clicked -
 * and the Studio draws everything. On the site itself, Val's menu is mounted
 * over the page. Never both: a menu inside the preview is a Studio in the
 * Studio.
 */
export function startValPage(state: ValPageState): () => void {
  try {
    // Where Val's app reads the project's config from, on every binding.
    sessionStorage.setItem(
      VAL_CONFIG_SESSION_STORAGE_KEY,
      JSON.stringify(state.config),
    );
  } catch {
    // No storage (a sandboxed frame, a private mode that refuses it): the
    // app falls back to its defaults.
  }
  if (isValCanvasFrame(window.location.search, readParentPathname())) {
    return startCanvasBridge({ draft: state.draft, version: state.version });
  }
  // The marks in a draft's text become attributes here too: they are what
  // the menu's "edit" finds content by, and until they are taken out of the
  // text they are (invisible) characters in it.
  const stopTagging = state.draft.draftMode ? watchStega() : () => {};
  const stopOverlay = startOverlay(state);
  return () => {
    stopOverlay();
    stopTagging();
  };
}

/**
 * The path of the document this one is framed by: `null` at the top, and for
 * a parent on another origin, whose `location` throws when read and which is
 * not the Studio anyway.
 */
function readParentPathname(): string | null {
  try {
    if (window.parent === window) {
      return null;
    }
    return window.parent.location.pathname;
  } catch {
    return null;
  }
}
