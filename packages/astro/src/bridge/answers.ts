import {
  installPageLog,
  readPageSnapshot,
  screenshotPage,
  VAL_CANVAS_MESSAGE,
  type ValCanvasPageMessage,
  type ValCanvasStudioMessage,
} from "@valbuild/shared/client";

/*
 * Ported unchanged from `packages/tanstack/src/ValCanvasBridge.tsx` (the
 * replies at its end). See `startCanvasBridge.ts`.
 */

/**
 * The page's log (`pageLog.ts`): started by whichever asks first, and the
 * same one for every asker after. `@valbuild/astro`'s client script may start
 * it earlier, before the page's own scripts run; the bridge starts it as late
 * as it starts, if nothing did.
 */
export function pageLog() {
  return installPageLog(window);
}

/** What `screenshotPage` answers: the picture, or why it could not be taken. */
export async function screenshotReply(
  message: Extract<ValCanvasStudioMessage, { type: "screenshotPage" }>,
): Promise<ValCanvasPageMessage> {
  try {
    return {
      val: VAL_CANVAS_MESSAGE,
      type: "pageScreenshot",
      requestId: message.requestId,
      screenshot: await screenshotPage(window, {
        ...(message.fullPage !== undefined
          ? { fullPage: message.fullPage }
          : {}),
        // The picker's highlight is the Studio's, not the page's.
        exclude: (element) => element.hasAttribute("data-val-picker"),
      }),
    };
  } catch (error) {
    return {
      val: VAL_CANVAS_MESSAGE,
      type: "pageScreenshot",
      requestId: message.requestId,
      screenshot: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** What `readPageLog` answers: the page's log, or why it could not be read. */
export function readPageLogReply(
  message: Extract<ValCanvasStudioMessage, { type: "readPageLog" }>,
): ValCanvasPageMessage {
  try {
    return {
      val: VAL_CANVAS_MESSAGE,
      type: "pageLogRead",
      requestId: message.requestId,
      log: pageLog().read({
        ...(message.sinceNavigation !== undefined
          ? { sinceNavigation: message.sinceNavigation }
          : {}),
        ...(message.levels !== undefined ? { levels: message.levels } : {}),
      }),
    };
  } catch (error) {
    return {
      val: VAL_CANVAS_MESSAGE,
      type: "pageLogRead",
      requestId: message.requestId,
      log: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** What `readPage` answers: the page read, or why it could not be. */
export function readPageReply(
  message: Extract<ValCanvasStudioMessage, { type: "readPage" }>,
): ValCanvasPageMessage {
  try {
    return {
      val: VAL_CANVAS_MESSAGE,
      type: "pageRead",
      requestId: message.requestId,
      snapshot: {
        ...readPageSnapshot(document, {
          ...(message.selector !== undefined
            ? { selector: message.selector }
            : {}),
          ...(message.maxItems !== undefined
            ? { maxItems: message.maxItems }
            : {}),
        }),
        // So the assistant notices the page threw without asking.
        log: pageLog().counts(),
      },
    };
  } catch (error) {
    return {
      val: VAL_CANVAS_MESSAGE,
      type: "pageRead",
      requestId: message.requestId,
      snapshot: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
