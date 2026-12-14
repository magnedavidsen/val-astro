/**
 * @jest-environment jsdom
 */
import {
  INLINE_EDITOR_ATTRIBUTE,
  readRendered,
  VAL_CANVAS_MESSAGE,
} from "@valbuild/shared/client";
import {
  CONFIRM_WAIT_MS,
  MAX_REFRESHES,
  REFRESHES_STORAGE_KEY,
  type ValPageDraft,
} from "./staleRefresh";
import { canvasPage, ELSEWHERE, modulePath, settle } from "./testKit";

/**
 * A server-rendered page keeping up with the Studio: a module the Studio
 * relays is not applied -- there is no store -- but says the document is
 * stale, and the page is rendered again once the server has the change.
 */
describe("the canvas bridge on a page that has gone stale", () => {
  const page = canvasPage();

  const PEOPLE = modulePath("/content/people.val.ts");
  const OTHER = modulePath("/content/other.val.ts");
  const version = (chain: string) => ({ schema: "s1", base: "b1", chain });
  /** Rendered with the draft of PEOPLE as it was after one patch. */
  const DRAFT: ValPageDraft = {
    draftMode: true,
    holds: [PEOPLE],
    holdsVersions: { [PEOPLE]: version("patch-1") },
  };

  let refresh: jest.Mock<void | Promise<void>, []>;
  beforeEach(() => {
    refresh = jest.fn();
  });

  const start = (draft: ValPageDraft = DRAFT) =>
    page.start(`<h1>Ada</h1>`, { draft, refresh });
  /** The Studio relaying a module, as its store reads it (`ModuleRead`). */
  const relay = (
    chain: string | null,
    moduleFilePath = PEOPLE,
    from?: typeof ELSEWHERE,
  ) =>
    page.tell(
      {
        val: VAL_CANVAS_MESSAGE,
        type: "sourceUpdate",
        moduleFilePath,
        read: {
          status: "ready",
          source: { first: "Grace" },
          from: "overlay",
          version: chain === null ? null : version(chain),
        },
      },
      from,
    );
  const synced = () =>
    page.tell({ val: VAL_CANVAS_MESSAGE, type: "sourcesSynced" });
  const confirmed = (seq: number | null, from?: typeof ELSEWHERE) =>
    page.tell({ val: VAL_CANVAS_MESSAGE, type: "confirmed", seq }, from);
  const refreshing = () =>
    page.of("refreshing").map((message) => message.pending);

  it("is refreshed once the server has what the Studio relayed", () => {
    start();
    relay("patch-2");
    // Typed, not yet saved: a refresh now would come back without it.
    expect(refresh).not.toHaveBeenCalled();
    confirmed(4);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refreshing()).toEqual([false, true]);
    // Told again, and told more while the refresh is out: still the one.
    confirmed(4);
    confirmed(5);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("does not apply what was relayed: the page is the server's", () => {
    start();
    relay("patch-2");
    expect(document.querySelector("h1")?.textContent).toBe("Ada");
  });

  it("is left alone when the Studio holds what the page was rendered with", () => {
    start();
    relay("patch-1");
    synced();
    confirmed(4);
    expect(refresh).not.toHaveBeenCalled();
    expect(refreshing()).toEqual([false]);
  });

  it("is stale for a module it was rendered without a draft of", () => {
    start();
    relay("patch-1", OTHER);
    confirmed(4);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("is stale for a module relayed without a version", () => {
    start();
    relay(null);
    confirmed(4);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("is current again when the Studio is back at what it was rendered with", () => {
    start();
    relay("patch-2");
    // An undo.
    relay("patch-1");
    confirmed(4);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("is never refreshed when it was rendered without the draft", () => {
    start({ draftMode: false, holds: [], holdsVersions: {} });
    relay("patch-2");
    confirmed(4);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("is refreshed by nobody but the Studio here", () => {
    start();
    relay("patch-2", PEOPLE, ELSEWHERE);
    confirmed(4);
    expect(refresh).not.toHaveBeenCalled();
    relay("patch-2");
    confirmed(4, ELSEWHERE);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("reloads the page when it is given no other way", () => {
    // jsdom does not navigate, and says so in its own way: only that the
    // default was reached for is held here.
    const reloaded = jest.fn();
    jest.spyOn(console, "error").mockImplementation(reloaded);
    page.start(`<h1>Ada</h1>`, { draft: DRAFT });
    relay("patch-2");
    confirmed(4);
    expect(refreshing()).toEqual([false, true]);
    expect(String(reloaded.mock.calls[0]?.[0])).toContain("navigation");
  });

  describe("a server that does not say how far it is", () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    it("is asked at once on the connection's `confirmed`", () => {
      start();
      relay("patch-2");
      synced();
      confirmed(null);
      expect(refresh).toHaveBeenCalledTimes(1);
    });

    it("is asked a moment after the last module arrived, with no `confirmed` at all", () => {
      start();
      relay("patch-2");
      jest.advanceTimersByTime(CONFIRM_WAIT_MS - 100);
      // Still typing: the wait starts over.
      relay("patch-3");
      jest.advanceTimersByTime(CONFIRM_WAIT_MS - 100);
      expect(refresh).not.toHaveBeenCalled();
      jest.advanceTimersByTime(100);
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(refreshing()).toEqual([false, true]);
    });

    it("...but a server that has said is waited for, however long the save takes", () => {
      start();
      synced();
      confirmed(4);
      relay("patch-2");
      jest.advanceTimersByTime(CONFIRM_WAIT_MS * 10);
      expect(refresh).not.toHaveBeenCalled();
      confirmed(5);
      expect(refresh).toHaveBeenCalledTimes(1);
    });

    it("asks nothing once the bridge has stopped", () => {
      const stop = start();
      relay("patch-2");
      stop();
      jest.advanceTimersByTime(CONFIRM_WAIT_MS * 2);
      expect(refresh).not.toHaveBeenCalled();
    });
  });

  /**
   * A refresh is another document, which knows nothing of the one before:
   * each `start` here is the page loaded again, as a reload leaves it.
   */
  describe("when a refresh did not make the page current", () => {
    /** The page loaded again, still rendered with the old draft, and caught up. */
    const reloaded = (seq: number | null) => {
      const stop = start();
      relay("patch-2");
      synced();
      confirmed(seq);
      return stop;
    };

    it("stops after three, says so once, and says what to do", () => {
      const warned = jest.spyOn(console, "warn").mockImplementation(() => {});
      for (let document = 1; document <= MAX_REFRESHES; document++) {
        reloaded(null)();
        expect(refresh).toHaveBeenCalledTimes(document);
      }
      expect(warned).not.toHaveBeenCalled();

      page.forget();
      reloaded(null);
      expect(refresh).toHaveBeenCalledTimes(MAX_REFRESHES);
      // Not left saying it is working on it.
      expect(refreshing()).toEqual([false, false]);
      expect(warned).toHaveBeenCalledTimes(1);
      expect(String(warned.mock.calls[0]?.[0])).toContain(
        `reloaded ${MAX_REFRESHES} times`,
      );
      expect(String(warned.mock.calls[0]?.[0])).toContain(PEOPLE);
      expect(String(warned.mock.calls[0]?.[0])).toContain("Reload the Studio");

      // Told again: nothing more, and nothing more said.
      confirmed(null);
      confirmed(9);
      expect(refresh).toHaveBeenCalledTimes(MAX_REFRESHES);
      expect(warned).toHaveBeenCalledTimes(1);
    });

    it("starts over when the Studio relays something else", () => {
      jest.spyOn(console, "warn").mockImplementation(() => {});
      for (let document = 1; document <= MAX_REFRESHES + 1; document++) {
        reloaded(null)();
      }
      expect(refresh).toHaveBeenCalledTimes(MAX_REFRESHES);
      start();
      // The next edit.
      relay("patch-3");
      confirmed(null);
      expect(refresh).toHaveBeenCalledTimes(MAX_REFRESHES + 1);
    });

    it("starts over once a page was current", () => {
      reloaded(null)();
      reloaded(null)();
      expect(window.sessionStorage.getItem(REFRESHES_STORAGE_KEY)).not.toBe(
        null,
      );
      // The refresh that helped: rendered with what the Studio holds.
      const stop = start({
        draftMode: true,
        holds: [PEOPLE],
        holdsVersions: { [PEOPLE]: version("patch-2") },
      });
      synced();
      confirmed(null);
      stop();
      expect(window.sessionStorage.getItem(REFRESHES_STORAGE_KEY)).toBe(null);
    });

    it("waits for the server to move rather than ask it the same again", () => {
      // The edit is typed and relayed, and not saved yet.
      reloaded(4)();
      expect(refresh).toHaveBeenCalledTimes(1);
      // The page that came back: stale as before, the server where it was.
      reloaded(4);
      expect(refresh).toHaveBeenCalledTimes(1);
      // Saved.
      confirmed(5);
      expect(refresh).toHaveBeenCalledTimes(2);
    });

    it("does not reload at all where nothing could count the reloads", () => {
      const warned = jest.spyOn(console, "warn").mockImplementation(() => {});
      jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new Error("The operation is insecure.");
      });
      reloaded(null);
      confirmed(null);
      expect(refresh).not.toHaveBeenCalled();
      expect(warned).toHaveBeenCalledTimes(1);
      expect(String(warned.mock.calls[0]?.[0])).toContain("sessionStorage");
    });
  });

  describe("a render id", () => {
    const render = (id: string) =>
      page.tell({ val: VAL_CANVAS_MESSAGE, type: "render", id, seq: 5 });

    it("is not written on a stale page: the next document shows the change", () => {
      start();
      relay("patch-2");
      render("r-a-1");
      confirmed(5);
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(readRendered(document)).toBeNull();
      expect(page.of("rendered")).toEqual([]);
    });

    it("is written at once on the document that was rendered with the change", () => {
      start({
        draftMode: true,
        holds: [PEOPLE],
        holdsVersions: { [PEOPLE]: version("patch-2") },
      });
      relay("patch-2");
      synced();
      confirmed(5);
      render("r-a-1");
      expect(readRendered(document)).toBe("r-a-1");
      expect(page.of("rendered")).toHaveLength(1);
    });
  });

  describe("a refresh that renders this document again", () => {
    it("says when it is done, and the page then shows what it waited to", async () => {
      let done = () => {};
      refresh.mockImplementation(
        () => new Promise<void>((resolve) => (done = resolve)),
      );
      start();
      relay("patch-2");
      page.tell({
        val: VAL_CANVAS_MESSAGE,
        type: "render",
        id: "r-a-1",
        seq: 5,
      });
      confirmed(5);
      expect(refreshing()).toEqual([false, true]);
      expect(page.of("rendered")).toEqual([]);
      done();
      await settle();
      expect(refreshing()).toEqual([false, true, false]);
      expect(readRendered(document)).toBe("r-a-1");
      // It holds what it was refreshed to: the same again is no news.
      relay("patch-2");
      confirmed(6);
      expect(refresh).toHaveBeenCalledTimes(1);
    });

    it("refreshes once more for what the server took meanwhile", async () => {
      let done = () => {};
      refresh.mockImplementation(
        () => new Promise<void>((resolve) => (done = resolve)),
      );
      start();
      relay("patch-2");
      confirmed(5);
      relay("patch-3");
      confirmed(6);
      confirmed(7);
      expect(refresh).toHaveBeenCalledTimes(1);
      done();
      await settle();
      expect(refresh).toHaveBeenCalledTimes(2);
    });

    it("says it stopped when the refresh failed, and stays stale", async () => {
      const warned = jest.spyOn(console, "warn").mockImplementation(() => {});
      refresh.mockImplementation(() => Promise.reject(new Error("offline")));
      start();
      relay("patch-2");
      confirmed(5);
      await settle();
      expect(refreshing()).toEqual([false, true, false]);
      expect(warned).toHaveBeenCalledTimes(1);
      page.tell({
        val: VAL_CANVAS_MESSAGE,
        type: "render",
        id: "r-a-1",
        seq: 5,
      });
      expect(readRendered(document)).toBeNull();
    });
  });

  describe("while a text is typed in on the page", () => {
    const TITLE = '/content/people.val.ts?p="first"';

    it("waits for the edit to end: a page replaced under the caret loses it", () => {
      page.replace(Element.prototype, "getClientRects", () => [{}]);
      page.start(`<h1 data-val-path='${TITLE}'>Ada</h1>`, {
        draft: DRAFT,
        refresh,
      });
      page.tell({
        val: VAL_CANVAS_MESSAGE,
        type: "editInline",
        requestId: "e1",
        candidates: [{ path: TITLE, kind: "string", value: "Ada" }],
      });
      expect(
        document.querySelector(`[${INLINE_EDITOR_ATTRIBUTE}]`),
      ).not.toBeNull();
      // Each key is an edit, relayed and then confirmed.
      relay("patch-2");
      confirmed(5);
      relay("patch-3");
      confirmed(6);
      expect(refresh).not.toHaveBeenCalled();
      page.tell({ val: VAL_CANVAS_MESSAGE, type: "stopInlineEdit" });
      expect(refresh).toHaveBeenCalledTimes(1);
    });
  });
});
