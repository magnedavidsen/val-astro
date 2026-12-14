import { initVal, type ModuleFilePath } from "@valbuild/core";
import { stegaEncode } from "@valbuild/react/stega";
import {
  pageLogOf,
  RENDER_ATTRIBUTE,
  type ValCanvasPageMessage,
  type ValCanvasStudioMessage,
} from "@valbuild/shared/client";
import { startCanvasBridge, type ValPageDraft } from "./startCanvasBridge";
import { REFRESHES_STORAGE_KEY } from "./staleRefresh";

/**
 * What every suite of the bridge needs around it, for the tests only: a
 * page (jsdom's document), a Studio to hear what the bridge posts, and a way
 * to speak as the Studio. Nothing of the product's is here: the bridge under
 * test is `startCanvasBridge` itself, and the edit tags are `stegaEncode`'s.
 */

const { s, c } = initVal();

/**
 * Content as an Astro page gets it from `fetchVal`: every string with its
 * edit tag, made by the encoder the readers use.
 */
export function taggedContent() {
  const schema = s.object({
    first: s.string(),
    last: s.string(),
    alt: s.string(),
  });
  const module = c.define("/content/people.val.ts", schema, {
    first: "Ada",
    last: "Lovelace",
    alt: "A portrait",
  });
  const content = stegaEncode(module, {});
  return {
    first: String(content.first),
    last: String(content.last),
    alt: String(content.alt),
    paths: {
      first: '/content/people.val.ts?p="first"',
      last: '/content/people.val.ts?p="last"',
      alt: '/content/people.val.ts?p="alt"',
    },
  };
}

/** A page rendered in draft mode, of a draft that changes no module. */
export const NO_DRAFT: ValPageDraft = {
  draftMode: true,
  holds: [],
  holdsVersions: {},
};

/** The Studio here: the frame's parent, at this page's own origin. */
type From = { source: Window | null; origin: string };

/** Another window holding a handle on this one. */
export const ELSEWHERE: From = {
  source: null,
  origin: "https://elsewhere.example",
};

/**
 * Call in a `describe`: a fresh page and Studio for each test, and
 * everything the bridge or the test put on the globals taken off after.
 */
export function canvasPage() {
  let posted: ValCanvasPageMessage[] = [];
  let stops: (() => void)[] = [];
  /**
   * What was on the globals before a test replaced it. Assigned rather than
   * spied on where jsdom has nothing to wrap (`ResizeObserver`,
   * `scrollIntoView`), so `restoreAllMocks` does not know about them.
   */
  const originals: { owner: object; key: string; value: unknown }[] = [];
  const replace = (owner: object, key: string, value: unknown) => {
    originals.push({
      owner,
      key,
      value: key in owner ? Reflect.get(owner, key) : undefined,
    });
    Reflect.set(owner, key, value);
  };

  beforeEach(() => {
    posted = [];
    stops = [];
    replace(
      globalThis,
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    jest.spyOn(window.parent, "postMessage").mockImplementation(((
      message: ValCanvasPageMessage,
    ) => {
      posted.push(message);
    }) as typeof window.postMessage);
  });

  afterEach(() => {
    for (const stop of stops) stop();
    document.body.innerHTML = "";
    document.documentElement.removeAttribute(RENDER_ATTRIBUTE);
    // The log is the window's, and outlives a bridge: one per test.
    pageLogOf(window)?.uninstall();
    window.sessionStorage.removeItem(REFRESHES_STORAGE_KEY);
    jest.restoreAllMocks();
    for (const { owner, key, value } of originals.reverse()) {
      if (value === undefined) Reflect.deleteProperty(owner, key);
      else Reflect.set(owner, key, value);
    }
    originals.length = 0;
  });

  return {
    replace,
    /** Everything the page has told the Studio, oldest first. */
    posted: () => posted,
    forget: () => {
      posted = [];
    },
    of<T extends ValCanvasPageMessage["type"]>(type: T) {
      return posted.filter(
        (message): message is Extract<ValCanvasPageMessage, { type: T }> =>
          message.type === type,
      );
    },
    /** Put `html` on the page and start the bridge on it. Returns its stop. */
    start(
      html: string,
      options: {
        draft?: ValPageDraft;
        refresh?: () => void | Promise<void>;
      } = {},
    ): () => void {
      document.body.innerHTML = html;
      const stop = startCanvasBridge({
        draft: options.draft ?? NO_DRAFT,
        version: "1.2.3",
        ...(options.refresh !== undefined ? { refresh: options.refresh } : {}),
      });
      stops.push(stop);
      return stop;
    },
    /** A message from the Studio here, or from `from`. */
    tell(
      message: ValCanvasStudioMessage,
      from: From = { source: window.parent, origin: window.location.origin },
    ) {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: message,
          source: from.source,
          origin: from.origin,
        }),
      );
    },
    /** The scan is coalesced into an animation frame; run it at once. */
    framesAtOnce() {
      replace(
        window,
        "requestAnimationFrame",
        (callback: FrameRequestCallback) => {
          callback(0);
          return 0;
        },
      );
    },
    stylesheet: () =>
      Array.from(document.querySelectorAll("style"))
        .map((style) => style.textContent)
        .join("\n"),
  };
}

/** Until what is queued has run: a message's answer, a promise's `then`. */
export const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Until `check` stops throwing, or a second has passed. */
export async function waitFor(check: () => void): Promise<void> {
  const until = Date.now() + 1000;
  for (;;) {
    try {
      check();
      return;
    } catch (error) {
      if (Date.now() > until) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
}

/** `path` as the module path it is. */
export function modulePath(path: string): ModuleFilePath {
  if (!isModuleFilePath(path)) throw new Error(`Not a module path: ${path}`);
  return path;
}

function isModuleFilePath(value: string): value is ModuleFilePath {
  return value.startsWith("/") && value.endsWith(".val.ts");
}
