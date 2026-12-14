import { Internal } from "@valbuild/core";
import {
  BRIDGE_CAPABILITIES,
  holdKeys,
  interactWithPage,
  isCodeChangedDetail,
  isOnValCanvasControls,
  isValCanvasStudioMessage,
  markEmptyTextFields,
  markRendered,
  replayKeys,
  restoreScroll,
  startElementPicking,
  startInlineEditFirst,
  findElementByValPath,
  watchPageLocation,
  VAL_CANVAS_EDITING_ATTRIBUTE,
  VAL_CANVAS_MESSAGE,
  VAL_RENDER_EVENT,
  VAL_RENDER_SHOWN_EVENT,
  type CanvasRequest,
  type ElementPicking,
  type HeldKeys,
  type InlineEditCandidate,
  type InlineEditing,
  type PickModifier,
  type ValCanvasPageMessage,
} from "@valbuild/shared/client";
import {
  pageLog,
  readPageLogReply,
  readPageReply,
  screenshotReply,
} from "./answers";
import { relayGestures } from "./gestures";
import { createOutlines } from "./outlines";
import { startScanning } from "./scan";
import { scrollWithinPage } from "./scrollWithinPage";
import { startStaleRefresh, type ValPageDraft } from "./staleRefresh";
import { watchStega } from "./tagStega";

export type { ValPageDraft } from "./staleRefresh";

/*
 * A PORT of `packages/tanstack/src/ValCanvasBridge.tsx` (of which
 * `packages/next/src/ValCanvasBridge.tsx` is a near-copy) to plain DOM, for
 * pages with no React: the same messages, answered the same way, with the
 * same checks on who is asking. A change to one of the three is a change to
 * ask of the other two. What differs here, and why:
 *
 * - No hooks: what was state and refs there is a variable in
 *   `startCanvasBridge`'s closure, and what was an effect is a function
 *   called when the variable is set. The parts that never touched React's
 *   state are in files of their own (`scan.ts`, `outlines.ts`,
 *   `gestures.ts`, `scrollWithinPage.ts`, `answers.ts`).
 * - No client store: a relayed module is not applied but taken as "this
 *   document is stale", and the page is rendered again by its server
 *   (`staleRefresh.ts`).
 * - No patched JSX runtime: the edit tags arrive in the HTML and are moved
 *   to `data-val-path` here (`tagStega.ts`).
 * - `quickPreview` is not answered, and so not listed in `ready`: see
 *   {@link CAPABILITIES}.
 *
 * This file and everything it imports must stay free of React and of zod:
 * it is in the browser bundle of every Astro site that opens in the Studio.
 * So `@valbuild/shared/client`, never `@valbuild/shared/internal`.
 */

/**
 * What this bridge answers: everything a bridge of this release does
 * (`BRIDGE_CAPABILITIES`) except `quickPreview`.
 *
 * A quick preview is the site's CLIENT code built in the Studio and
 * rendered over the last build's HTML by `ValProvider` (`quickPreview.ts`):
 * a React app's bundle under `/_app/`, and a provider to render it. An Astro
 * page has neither, so storing the files would answer "stored" for a
 * preview that then shows nothing. Not listed, the Studio says at once that
 * this page cannot, instead of waiting.
 */
const NOT_ANSWERED: readonly CanvasRequest[] = ["quickPreview"];
export const CAPABILITIES: readonly CanvasRequest[] =
  BRIDGE_CAPABILITIES.filter((request) => !NOT_ANSWERED.includes(request));

/**
 * This document, among the ones the frame loads: sent with every `ready`
 * (see `document` there). Made when the module is evaluated, which is once
 * per document. Not `crypto.randomUUID`, which an insecure context lacks.
 */
const DOCUMENT_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

const NO_PATHS: ReadonlySet<string> = new Set();

/**
 * The page's half of the canvas protocol, for a page rendered by Astro.
 *
 * Started only in the studio's canvas frame (`isValCanvasFrame`). Its job is
 * to tell the studio where Val's content is on the page, and to do the
 * things the studio can ask of a document it cannot touch: outline an
 * element, treat a click as a pick rather than as a click, put a caret in a
 * text, read the page for the assistant.
 *
 * Nothing here is visible on the customer's own site -- it is not started
 * there at all.
 *
 * Returns the stop: every listener, observer, timer and style it added is
 * taken away. (Not the `data-val-path` attributes: they are the page's
 * content, tagged.)
 */
export function startCanvasBridge(opts: {
  draft: ValPageDraft;
  /** @valbuild/astro's version, for `ready.bridge`. */
  version: string | null;
  /** Re-render the page with the server's current draft. Default: `() => window.location.reload()`. */
  refresh?: () => void | Promise<void>;
}): () => void {
  const stops: (() => void)[] = [];
  const root = document.documentElement;

  const post = (message: ValCanvasPageMessage) => {
    // `*` as the target origin: the studio and the page share an origin today,
    // but the frame does not know the parent's origin for certain and naming
    // the wrong one silently drops the message. Nothing sent here is
    // sensitive -- it is the positions of elements on a page the parent is
    // already displaying.
    window.parent.postMessage(message, "*");
  };

  let picking = false;
  /**
   * Picking ANY element (`pickElements`), as the studio last said. `null`
   * until it says.
   */
  let elementPicking: {
    enabled: boolean;
    active: boolean;
    modifier: PickModifier;
    keepPicked: boolean;
    fieldsOnly: boolean;
    color: string | null;
  } | null = null;
  /** The picker, while `pickElements` is enabled, and the modifier it was started with. */
  let elementPicker: {
    picking: ElementPicking;
    modifier: PickModifier;
  } | null = null;
  /** A scroll back to where the last build was, still trying. */
  let stopRestoring: (() => void) | null = null;
  /**
   * The field being edited on the page itself (`editInline`), or the last
   * one that was. See `inlineEditing.ts` in `@valbuild/shared`, which every
   * binding runs.
   */
  let inlineEditing: InlineEditing | null = null;
  /**
   * The last pick: the element and where on it. `editInline` is the Studio's
   * answer to a `clicked`, and the caret belongs where that click was.
   */
  let lastPick: { element: Element; x: number; y: number } | null = null;
  /**
   * The page's texts as the Studio last said (`textFields`), and the origin
   * that said it, which is the only one an edit started from them answers.
   * `null` until it says: a Studio that predates it never does, and every
   * click then asks, as before.
   */
  let textFields: {
    editing: boolean;
    editable: ReadonlyMap<string, InlineEditCandidate>;
    empty: ReadonlySet<string>;
    origin: string;
  } | null = null;
  /**
   * Whether the edit in progress was started here, in a click, rather than
   * by `editInline`: an `editInline` that arrives after it answers a click
   * from before it, and must not take the caret away.
   */
  let startedOnClick = false;
  /**
   * The keys pressed since a click the Studio was asked about, until it
   * answers: see `inlineEditKeys.ts`.
   */
  let heldKeys: HeldKeys | null = null;

  /*
   * The edit tags the server's HTML carries, moved to `data-val-path`: now,
   * before anything below looks for what Val has on the page, and as the
   * page changes. Its writes are mutations the scan below watches for.
   */
  stops.push(watchStega(document));

  const outlines = createOutlines(document);
  stops.push(outlines.remove);

  const scanner = startScanning({
    post,
    // An emptied text is given room only while Select is on.
    emptyTexts: () => (picking ? (textFields?.empty ?? NO_PATHS) : NO_PATHS),
  });
  stops.push(scanner.stop);

  const stale = startStaleRefresh({
    draft: opts.draft,
    refresh: opts.refresh ?? (() => window.location.reload()),
    // Relayed as it changes, not polled: the studio only has to know the
    // two edges.
    pending: (pending) =>
      post({ val: VAL_CANVAS_MESSAGE, type: "refreshing", pending }),
    busy: () => inlineEditing?.isActive() === true,
  });
  stops.push(stale.stop);

  /**
   * An answer about the text being typed in, on its way to `send`. When it
   * says the edit ended, a refresh that waited for the caret is made.
   */
  const editReply =
    (send: (answer: ValCanvasPageMessage) => void) =>
    (answer: ValCanvasPageMessage) => {
      send(answer);
      if (answer.type === "inlineEditEnded") stale.resume();
    };

  /** The page shows the change `id`: written on it, and the Studio told. */
  const rendered = (id: string) => {
    markRendered(document, id);
    post({ val: VAL_CANVAS_MESSAGE, type: "rendered", id });
  };
  const onRenderShown = (event: Event) => {
    if (!(event instanceof CustomEvent)) return;
    const id: unknown = Reflect.get(Object(event.detail), "id");
    if (typeof id === "string") rendered(id);
  };
  window.addEventListener(VAL_RENDER_SHOWN_EVENT, onRenderShown);
  stops.push(() =>
    window.removeEventListener(VAL_RENDER_SHOWN_EVENT, onRenderShown),
  );

  /**
   * Select on or off. Said on the document too, for controls drawn on the
   * page that are shown only while it is on. Off: an emptied text has its
   * room taken away, and keys held for an answer to a pick are dropped. On:
   * it has its room again.
   */
  const setPicking = (next: boolean) => {
    if (next === picking) return;
    picking = next;
    root.toggleAttribute(VAL_CANVAS_EDITING_ATTRIBUTE, picking);
    outlines.setPicking(picking);
    if (!picking) {
      heldKeys?.release();
      heldKeys = null;
    }
    scanner.scan();
  };
  stops.push(() => root.removeAttribute(VAL_CANVAS_EDITING_ATTRIBUTE));

  /**
   * Picking any element: the page's own elements, which only this side of
   * the frame can reach. The listeners and the outlines are
   * `startElementPicking`'s (`@valbuild/shared`), so every binding runs the
   * same picker; what crosses back is the element described.
   *
   * Called whenever `pickElements` or the theme's colour changes: the
   * picker is started when enabled, started again for another modifier,
   * and stopped when not.
   */
  const syncElementPicker = () => {
    const enabled = elementPicking?.enabled === true;
    const modifier = elementPicking?.modifier ?? "alt";
    const color = elementPicking?.color ?? outlines.selection();
    if (
      elementPicker !== null &&
      (!enabled || elementPicker.modifier !== modifier)
    ) {
      elementPicker.picking.stop();
      elementPicker = null;
    }
    if (enabled && elementPicker === null) {
      elementPicker = {
        modifier,
        picking: startElementPicking(document.body, {
          modifier,
          // Read when a pointer moves, long after this was started.
          active: () => elementPicking?.active === true,
          fieldsOnly: () => elementPicking?.fieldsOnly === true,
          color,
          onPick: (element) =>
            post({ val: VAL_CANVAS_MESSAGE, type: "elementPicked", element }),
          onStop: () =>
            post({ val: VAL_CANVAS_MESSAGE, type: "elementPickingStopped" }),
        }),
      };
    }
    if (elementPicking?.keepPicked === false) {
      elementPicker?.picking.clearPicked();
    }
    elementPicker?.picking.setColor(color);
  };
  stops.push(() => {
    elementPicker?.picking.stop();
    elementPicker = null;
  });

  // What the studio asks for.
  const onMessage = (event: MessageEvent) => {
    if (!isValCanvasStudioMessage(event.data)) return;
    const message = event.data;
    /** From the frame's parent, when that is the Studio here: this page's own origin. */
    const fromStudioHere =
      event.source === window.parent && event.origin === window.location.origin;
    if (message.type === "rescan") {
      scanner.scan();
      return;
    }
    if (message.type === "setPicking") {
      setPicking(message.picking);
      return;
    }
    if (message.type === "textFields") {
      // What starts an edit on a click, so as `editInline`: only from the
      // frame's parent, when that is the Studio here.
      if (!fromStudioHere) return;
      textFields = {
        editing: message.editing,
        editable: new Map(
          message.editable.map((candidate) => [candidate.path, candidate]),
        ),
        empty: new Set(message.empty),
        origin: event.origin,
      };
      scanner.scan();
      return;
    }
    if (message.type === "pickElements") {
      elementPicking = {
        enabled: message.enabled,
        active: message.active,
        modifier: message.modifier,
        keepPicked: message.keepPicked,
        fieldsOnly: message.fieldsOnly === true,
        color: message.color ?? null,
      };
      syncElementPicker();
      return;
    }
    if (message.type === "scrollTo") {
      // Where the build before this one was: a new build swapped in at the
      // same place.
      stopRestoring?.();
      stopRestoring = restoreScroll(window, message.x, message.y);
      return;
    }
    if (message.type === "readPage") {
      // The assistant's `read_page`: what is on the page, read here, where
      // the page's elements are. The page's words, unpublished ones
      // included, so only for the frame's parent, and only when that is the
      // Studio here, at this page's own origin -- and answered to it alone,
      // not to `*`.
      if (!fromStudioHere) return;
      window.parent.postMessage(readPageReply(message), event.origin);
      return;
    }
    if (message.type === "readPageLog") {
      // The assistant's `read_page_log`: what the page logged as going
      // wrong. As `readPage`: only for the frame's parent, when that is
      // the Studio here, and answered to it alone.
      if (!fromStudioHere) return;
      window.parent.postMessage(readPageLogReply(message), event.origin);
      return;
    }
    if (message.type === "interact") {
      // The assistant's `interact_page`: do something on the page and
      // read it once it settled (`pageInteraction.ts`) -- a click or
      // Enter/Space only once the person allowed it. As `readPage`: only
      // for the frame's parent, when that is the Studio here, and answered
      // to it alone.
      if (!fromStudioHere) return;
      const asker = event.origin;
      const { requestId } = message;
      void interactWithPage(
        window,
        {
          action: message.action,
          ...(message.maxItems !== undefined
            ? { maxItems: message.maxItems }
            : {}),
          ...(message.timeoutMs !== undefined
            ? { timeoutMs: message.timeoutMs }
            : {}),
          ...(message.logFrom !== undefined
            ? { logFrom: message.logFrom }
            : {}),
          // The person's Allow, for a click or Enter/Space, and which
          // document this is: both in the element's fingerprint.
          ...(message.approved !== undefined
            ? { approved: message.approved }
            : {}),
          document: DOCUMENT_ID,
        },
        pageLog(),
      ).then((outcome) => {
        const answer: ValCanvasPageMessage = {
          val: VAL_CANVAS_MESSAGE,
          type: "interacted",
          requestId,
          outcome,
          // Which document answered: see `interacted` in the protocol.
          document: DOCUMENT_ID,
        };
        window.parent.postMessage(answer, asker);
      });
      return;
    }
    if (message.type === "screenshotPage") {
      // The assistant's `screenshot_page`: a picture of the page, drawn
      // here. As `readPage`: only for the frame's parent, when that is the
      // Studio here, and answered to it alone.
      if (!fromStudioHere) return;
      const asker = event.origin;
      void screenshotReply(message).then((reply) =>
        window.parent.postMessage(reply, asker),
      );
      return;
    }
    if (message.type === "quickPreview") {
      // Not answered, and not asked of a bridge that does not list it:
      // see `CAPABILITIES`.
      return;
    }
    if (message.type === "stopInlineEdit") {
      inlineEditing?.stop();
      return;
    }
    if (message.type === "focusInlineEdit") {
      inlineEditing?.focus();
      return;
    }
    if (message.type === "applyInlineEdit") {
      // What one of the Studio's controls made of the text being typed
      // in. It replaces what is on the page, so as `editInline`: only
      // from the frame's parent, when that is the Studio here.
      if (!fromStudioHere) return;
      if (inlineEditing === null || !inlineEditing.isActive()) return;
      if (inlineEditing.path !== message.path) return;
      inlineEditing.apply(message.value, message.selection);
      return;
    }
    if (message.type === "markInlineEdit") {
      // Bold pressed with only a caret: for what is typed next. From the
      // Studio only, as `applyInlineEdit`.
      if (!fromStudioHere) return;
      if (inlineEditing === null || !inlineEditing.isActive()) return;
      if (inlineEditing.path !== message.path) return;
      inlineEditing.mark(message.styles, message.selection);
      return;
    }
    if (message.type === "editInline") {
      // A field's words go back as they are typed, unpublished ones
      // included. As `readPage`: only for the frame's parent, when that
      // is the Studio here, and answered to it alone.
      if (!fromStudioHere) return;
      const asker = event.origin;
      const reply = editReply((answer) =>
        window.parent.postMessage(answer, asker),
      );
      const pick = lastPick;
      lastPick = null;
      const held = heldKeys;
      heldKeys = null;
      const keys = held?.release() ?? [];
      // The answer to a click from before the one that started the edit
      // in progress, by itself: that click is what the person did last.
      if (
        pick === null &&
        startedOnClick &&
        inlineEditing?.isActive() === true
      ) {
        reply({
          val: VAL_CANVAS_MESSAGE,
          type: "inlineEditUnavailable",
          requestId: message.requestId,
        });
        return;
      }
      // One edit at a time, and the element of the last one back as the
      // page has it: it may be the very one asked for again.
      inlineEditing?.release();
      inlineEditing = null;
      startedOnClick = false;
      const started = startInlineEditFirst(message.candidates, pick, {
        color: outlines.selection(),
        reply,
      });
      if (started !== null) {
        inlineEditing = started.editing;
        reply({
          val: VAL_CANVAS_MESSAGE,
          type: "inlineEditStarted",
          requestId: message.requestId,
          path: started.path,
        });
        // What was typed while the Studio was being asked, now that
        // there is somewhere for it to go: after `inlineEditStarted`,
        // so the Studio is listening for what it types.
        replayKeys(document, keys);
        return;
      }
      // Nothing on the page shows one of them and nothing else: the
      // Studio opens the field in its own column, and types the keys
      // pressed meanwhile there, where it puts the caret.
      reply({
        val: VAL_CANVAS_MESSAGE,
        type: "inlineEditUnavailable",
        requestId: message.requestId,
        ...(keys.length > 0 ? { keys } : {}),
      });
      return;
    }
    if (message.type === "theme") {
      outlines.setColors({
        selection: message.selection,
        selectionSoft: message.selectionSoft,
      });
      syncElementPicker();
      return;
    }
    if (message.type === "sourceUpdate") {
      /*
       * Not applied: there is no store here to apply it to, and the HTML
       * is the server's. That it was sent says this document is stale
       * (`staleRefresh.ts`); what replaces it is `confirmed`, below.
       *
       * Only from the Studio here, which the React bridges do not ask of
       * this message: there it changes what a hook returns, here it ends
       * in the page being replaced, and that is not for any window with a
       * handle on this one to cause.
       */
      if (!fromStudioHere) return;
      stale.sourceUpdate(message.moduleFilePath, message.read);
      return;
    }
    if (message.type === "sourcesSynced") {
      if (!fromStudioHere) return;
      stale.sourcesSynced();
      return;
    }
    if (message.type === "confirmed") {
      // How far the server holds the editor's changes: what a stale page
      // is rendered again on. From the Studio here, as `sourceUpdate`.
      if (!fromStudioHere) return;
      stale.confirmed(message.seq);
      return;
    }
    if (message.type === "render") {
      // Which change the page shows, written on it for `read_page`
      // (`renderMark.ts`). Only from the Studio: an id from anywhere else
      // would let another window say what the page shows.
      if (!fromStudioHere) return;
      const id = message.id;
      // Something on the page -- an island with a provider of Val's -- may
      // take it when it has content of its own to wait for, and says when
      // it shows it (`VAL_RENDER_SHOWN_EVENT`).
      const taken = !window.dispatchEvent(
        new CustomEvent(VAL_RENDER_EVENT, {
          detail: { id, seq: message.seq },
          cancelable: true,
        }),
      );
      /*
       * Written at once unless this document is stale: the Studio relays
       * an edit before it sends the edit's id, so a document nothing was
       * relayed to shows it. A stale one never will: the refresh replaces
       * it, and the Studio sends every id again to the document that
       * comes (`connectRenderTarget`), which is rendered with the change.
       */
      if (!taken) stale.whenCurrent(() => rendered(id));
      return;
    }
    outlines.setHighlighted(message.path);
    if (message.path !== null && message.scrollIntoView) {
      const target = findElementByValPath(message.path);
      // NOT `scrollIntoView` -- see `scrollWithinPage`.
      if (target !== null) scrollWithinPage(target);
    }
  };
  window.addEventListener("message", onMessage);
  stops.push(() => window.removeEventListener("message", onMessage));

  /**
   * What a hook of Val's on the page -- in a React island -- could not read
   * for its schema: the Studio says the code changed, with a reload. Each
   * change the page announces (`val-overlay-spa`, `codeChanged`).
   */
  const onOverlayEvent = (event: Event) => {
    if (!(event instanceof CustomEvent)) return;
    if (!isCodeChangedDetail(event.detail)) return;
    post({
      val: VAL_CANVAS_MESSAGE,
      type: "codeChanged",
      modules: event.detail.modules,
    });
  };
  window.addEventListener("val-overlay-spa", onOverlayEvent);
  stops.push(() =>
    window.removeEventListener("val-overlay-spa", onOverlayEvent),
  );

  /**
   * Picking.
   *
   * Capture phase, and the event is stopped: the point of picking mode is that
   * a click means "this one" rather than what the page would do with it, and a
   * link that navigates has taken the canvas somewhere else before the studio
   * hears anything.
   */
  const onClick = (event: MouseEvent) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    // Val's own controls on a list of components, not the page's content:
    // the click is theirs, wherever in the page they are drawn.
    if (isOnValCanvasControls(target)) return;
    // A click in the field being typed in places the caret, and that is
    // all it does: it is neither a pick nor a click on the link or button
    // the text happens to be in. (The caret is the mousedown's, so
    // cancelling the click leaves it where it was put.)
    if (
      inlineEditing !== null &&
      inlineEditing.isActive() &&
      inlineEditing.contains(target)
    ) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!picking) return;
    const tagged = target.closest("[data-val-path]");
    const attribute = tagged?.getAttribute("data-val-path");
    if (!tagged || !attribute) return;
    event.preventDefault();
    event.stopPropagation();
    const paths = Internal.splitJoinedSourcePaths(attribute);
    const pick = { element: tagged, x: event.clientX, y: event.clientY };
    heldKeys?.release();
    heldKeys = null;
    /*
     * Select & edit, and the Studio has said which of this element's
     * fields are texts and what they hold: the edit starts HERE, in the
     * click, rather than a round trip across the frame later. Keys typed
     * straight after the click then go into the text -- in that round
     * trip they went to the page's body, which drops them -- and a phone
     * opens its keyboard, which it does only for a focus given in the tap.
     * Which element shows a field is still decided as `editInline` decides
     * it (`canEditInline`), from the values the Studio sent.
     */
    const known = textFields;
    const offered =
      known !== null && known.editing
        ? paths.flatMap((path) => known.editable.get(path) ?? [])
        : [];
    if (known !== null && offered.length > 0) {
      const reply = editReply((answer) =>
        window.parent.postMessage(answer, known.origin),
      );
      inlineEditing?.release();
      inlineEditing = null;
      startedOnClick = false;
      const started = startInlineEditFirst(offered, pick, {
        color: outlines.selection(),
        reply,
      });
      if (started !== null) {
        inlineEditing = started.editing;
        startedOnClick = true;
        lastPick = null;
        reply({
          val: VAL_CANVAS_MESSAGE,
          type: "inlineEditStarted",
          requestId: null,
          path: started.path,
        });
        return;
      }
      /*
       * A text, but not as the Studio last said: its value changed since
       * (an edit a moment ago, still on its way). The Studio is asked, as
       * for any pick, and the keys pressed until it answers are held
       * rather than lost.
       */
      heldKeys = holdKeys(window);
    }
    lastPick = pick;
    post({ val: VAL_CANVAS_MESSAGE, type: "clicked", paths });
  };
  document.addEventListener("click", onClick, { capture: true });
  stops.push(() =>
    document.removeEventListener("click", onClick, { capture: true }),
  );

  // Esc while picking fields: the key goes to the page, which has the focus
  // once it has been clicked, so the studio hears of it only from here.
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape" && picking) {
      post({ val: VAL_CANVAS_MESSAGE, type: "pickingStopped" });
    }
  };
  window.addEventListener("keydown", onKey);
  stops.push(() => window.removeEventListener("keydown", onKey));

  stops.push(relayGestures(post));

  // A document that replaced one which said it was refreshing is not.
  post({ val: VAL_CANVAS_MESSAGE, type: "refreshing", pending: false });

  // Announce the frame, and say whether it is actually showing draft content.
  const { draftMode, holds, holdsVersions } = opts.draft;
  post({
    val: VAL_CANVAS_MESSAGE,
    type: "ready",
    draftMode,
    url: window.location.href,
    ...(holds.length > 0 ? { holds: [...holds] } : {}),
    ...(Object.keys(holdsVersions).length > 0 ? { holdsVersions } : {}),
    // What this bridge answers, so the Studio never waits on a request
    // it would not: see `capabilities` in the protocol.
    capabilities: [...CAPABILITIES],
    document: DOCUMENT_ID,
    bridge: { package: "@valbuild/astro", version: opts.version },
  });

  // The page's log, if nothing on the page started it already.
  pageLog();

  // Where the page is, as it moves: a new build is opened there. The log
  // hears of it too, so a client-side navigation starts a new page in it.
  stops.push(
    watchPageLocation(window, (location) => {
      pageLog().noteLocation();
      post({ val: VAL_CANVAS_MESSAGE, type: "location", ...location });
    }),
  );

  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    stopRestoring?.();
    stopRestoring = null;
    // First: ending the edit below must not be what refreshes the page.
    stale.stop();
    // The page gets its element back, and the keys go where they were going.
    inlineEditing?.release();
    inlineEditing = null;
    heldKeys?.release();
    heldKeys = null;
    for (const stop of stops.reverse()) stop();
    // The room given to emptied texts, which is the bridge's own mark.
    markEmptyTextFields(document, NO_PATHS, Internal.splitJoinedSourcePaths);
  };
}
