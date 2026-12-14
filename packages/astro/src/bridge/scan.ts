import { Internal } from "@valbuild/core";
import {
  markEmptyTextFields,
  VAL_CANVAS_MESSAGE,
  type ValCanvasElement,
  type ValCanvasPageMessage,
} from "@valbuild/shared/client";

/*
 * Ported from `packages/tanstack/src/ValCanvasBridge.tsx` (`scan` and the two
 * effects that run it). See `startCanvasBridge.ts`.
 */

/**
 * How often the page is re-measured even when nothing said it changed.
 *
 * A backstop, not the mechanism -- the observers below carry the responsive
 * case. Slow enough to be free, fast enough that a field which appeared late is
 * in the list before anyone goes looking for it.
 */
const RESCAN_INTERVAL_MS = 5000;

export type Scanner = {
  /** Measure now, and post `elements` if it differs from the last posted. */
  scan(): void;
  /** Stop every observer, listener and timer. */
  stop(): void;
};

/**
 * Every element Val tagged, with where it is on the page: told to the Studio
 * now, whenever the page could have moved, and every few seconds regardless.
 */
export function startScanning(options: {
  post: (message: ValCanvasPageMessage) => void;
  /** The Studio's empty texts to give room: none unless Select is on. */
  emptyTexts: () => ReadonlySet<string>;
}): Scanner {
  /**
   * The last payload posted, as a string.
   *
   * The periodic scan below runs whether or not anything moved, and an
   * unchanged payload costs the studio a re-render of the fields column for
   * nothing. Compared as a string because the comparison has to be by value --
   * every scan builds fresh objects.
   */
  let lastPosted: string | null = null;

  const scan = () => {
    // Before measuring: an emptied text measures with the room it is given
    // while Select is on, so the Studio's outline of it has a size too.
    markEmptyTextFields(
      document,
      options.emptyTexts(),
      Internal.splitJoinedSourcePaths,
    );
    const elements: ValCanvasElement[] = [];
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    document.querySelectorAll("[data-val-path]").forEach((el) => {
      if (!(el instanceof HTMLElement) && !(el instanceof SVGElement)) return;
      const attribute = el.getAttribute("data-val-path");
      if (!attribute) return;
      /**
       * A `<source>` has no box of its own, so its `<video>`/`<picture>` parent
       * is measured instead -- the same substitution the overlay makes, and for
       * the same reason: an element with a zero-size rect cannot be pointed at.
       */
      let measured: Element = el;
      if (el.tagName === "SOURCE") {
        const parent = el.parentElement;
        if (
          parent &&
          (parent.tagName === "VIDEO" || parent.tagName === "PICTURE")
        ) {
          measured = parent;
        }
      }
      /**
       * Skipped only when it has no box at all -- `display: none`, or inside
       * something that is -- and NOT when the box is merely empty.
       *
       * A field emptied in the Studio is still on the page: an inline element
       * with no text measures 0x0, and it is the field being edited. Dropping
       * it took the field out of the Studio's "On this page" column mid-edit,
       * and with it every other path on the same element: clearing a link's
       * label also removed its `href`. What the column needs to know is
       * whether the content is on the page, and an empty box answers yes.
       */
      if (measured.getClientRects().length === 0) return;
      const rect = measured.getBoundingClientRect();
      elements.push({
        // Split by the same helper the rest of Val uses, so the studio gets
        // the paths back in exactly the form it holds them in.
        paths: Internal.splitJoinedSourcePaths(attribute),
        // Page coordinates, not viewport: the studio scales and offsets the
        // whole document, so a viewport-relative box would be wrong the moment
        // the frame scrolled.
        rect: {
          top: rect.top + scrollY,
          left: rect.left + scrollX,
          width: rect.width,
          height: rect.height,
        },
      });
    });
    const message: ValCanvasPageMessage = {
      val: VAL_CANVAS_MESSAGE,
      type: "elements",
      elements,
      pageSize: {
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      },
    };
    const serialized = JSON.stringify(message);
    if (serialized === lastPosted) return;
    lastPosted = serialized;
    options.post(message);
  };

  /**
   * Re-scan whenever the page could have moved.
   *
   * Coalesced into one animation frame: a layout change fires mutation,
   * resize and scroll events together, and scanning three times produces three
   * identical messages.
   */
  let frame: number | null = null;
  const schedule = () => {
    if (frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      scan();
    });
  };
  schedule();
  const mutations = new MutationObserver(schedule);
  mutations.observe(document.body ?? document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["data-val-path", "class", "style"],
  });
  const resizes = new ResizeObserver(schedule);
  resizes.observe(document.documentElement);
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  // Images and fonts land after the first paint and move everything below
  // them, so the boxes measured before `load` are stale by definition.
  window.addEventListener("load", schedule);

  /**
   * And re-scan every few seconds regardless.
   *
   * The event-driven scan above is not enough in practice, and the way it fails
   * is confusing rather than obviously broken: the fields column shows some of
   * what is on the page and not the rest, until you happen to edit one of the
   * missing ones and they appear. Anything that tags content after the observers
   * are set up but produces no mutation they watch -- HTML streamed in, an
   * element that measured zero because its image had not decoded, content
   * revealed by something outside `data-val-path`, `class` and `style` -- is
   * invisible until the next unrelated change. A slow poll costs nothing and
   * closes all of those at once, without having to guess which one it was.
   *
   * Idle-scheduled, and never on the frame's critical path. A scan is a
   * `querySelectorAll` plus a forced layout per tagged element, which is exactly
   * the kind of work that should wait for a gap rather than take one -- and this
   * runs inside the customer's own page, where Val is a guest. Skipped entirely
   * while the frame is hidden, where the boxes cannot have moved and nobody is
   * looking at them.
   */
  let idle: number | null = null;
  const runWhenIdle = () => {
    if (document.hidden || idle !== null) return;
    // `requestIdleCallback` where it exists, a timeout where it does not
    // (Safari). The timeout option matters: without it a busy page can defer
    // an idle callback indefinitely, which is the one outcome worse than
    // scanning at a bad moment.
    if (typeof window.requestIdleCallback === "function") {
      idle = window.requestIdleCallback(
        () => {
          idle = null;
          scan();
        },
        { timeout: 1000 },
      );
    } else {
      idle = window.setTimeout(() => {
        idle = null;
        scan();
      }, 0);
    }
  };
  const interval = window.setInterval(runWhenIdle, RESCAN_INTERVAL_MS);

  return {
    scan,
    stop() {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      mutations.disconnect();
      resizes.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("load", schedule);
      window.clearInterval(interval);
      if (idle === null) return;
      if (typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idle);
      } else {
        window.clearTimeout(idle);
      }
      idle = null;
    },
  };
}
