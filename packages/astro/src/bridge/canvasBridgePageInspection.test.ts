/**
 * @jest-environment jsdom
 */
import {
  BRIDGE_CAPABILITIES,
  readRendered,
  VAL_CANVAS_MESSAGE,
  VAL_RENDER_EVENT,
  VAL_RENDER_SHOWN_EVENT,
  type CanvasRequest,
  type ValCanvasPageMessage,
  type ValCanvasStudioMessage,
} from "@valbuild/shared/client";
import { CAPABILITIES } from "./startCanvasBridge";
import { canvasPage, ELSEWHERE, modulePath, settle, waitFor } from "./testKit";

/**
 * The Studio looking at the page: where it is (so a new build opens at
 * the same place), scrolling it there, and what is on it (`read_page`).
 * Ported from `packages/tanstack/src/canvasBridgePageInspection.test.tsx`.
 */
describe("the canvas bridge, looked at from the Studio", () => {
  const page = canvasPage();

  it("says where the page is", () => {
    window.history.replaceState(null, "", "/about?val_canvas=1");
    page.start("");
    expect(page.posted()).toContainEqual({
      val: VAL_CANVAS_MESSAGE,
      type: "location",
      path: "/about",
      scrollX: 0,
      scrollY: 0,
    });
  });

  it("scrolls to where it is told", () => {
    const scrollTo = jest
      .spyOn(window, "scrollTo")
      .mockImplementation(() => {});
    page.start("");
    page.tell({ val: VAL_CANVAS_MESSAGE, type: "scrollTo", x: 0, y: 640 });
    expect(scrollTo).toHaveBeenCalledWith(0, 640);
  });

  it("answers readPage with what is on the page", async () => {
    page.start(`<main><h1>Our people</h1><p>Twelve of us.</p></main>`);
    page.tell({
      val: VAL_CANVAS_MESSAGE,
      type: "readPage",
      requestId: "r1",
      selector: "main > h1",
    });
    await settle();
    expect(page.of("pageRead")[0]).toMatchObject({
      requestId: "r1",
      snapshot: { element: { tag: "h1", text: "Our people" } },
    });
  });

  it("tells what is on the page to nobody but its parent", async () => {
    page.start(`<main><p>Unpublished words</p></main>`);
    page.tell(
      { val: VAL_CANVAS_MESSAGE, type: "readPage", requestId: "r2" },
      ELSEWHERE,
    );
    await settle();
    expect(page.of("pageRead")).toEqual([]);
  });

  describe("ready", () => {
    it("says what it answers, which document it is, and which package", () => {
      page.start("");
      expect(page.of("ready")).toEqual([
        {
          val: VAL_CANVAS_MESSAGE,
          type: "ready",
          draftMode: true,
          url: window.location.href,
          capabilities: [...CAPABILITIES],
          // Which document, so the Studio can tell a new page from this one
          // speaking again.
          document: expect.any(String),
          bridge: { package: "@valbuild/astro", version: "1.2.3" },
        },
      ]);
    });

    it("answers all a bridge of this release does but a quick preview", () => {
      expect(
        BRIDGE_CAPABILITIES.filter(
          (request) => !CAPABILITIES.includes(request),
        ),
      ).toEqual(["quickPreview"]);
    });

    it("says what the server rendered the page with", () => {
      const people = modulePath("/content/people.val.ts");
      const version = { schema: "s1", base: "b1", chain: "c1" };
      page.start("", {
        draft: {
          draftMode: true,
          holds: [people],
          holdsVersions: { [people]: version },
        },
      });
      expect(page.of("ready")[0]).toMatchObject({
        draftMode: true,
        holds: [people],
        holdsVersions: { [people]: version },
      });
    });

    it("says when the page was rendered without the draft", () => {
      page.start("", {
        draft: { draftMode: false, holds: [], holdsVersions: {} },
      });
      expect(page.of("ready")[0]).toMatchObject({ draftMode: false });
    });
  });

  it("answers every request it says it answers", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    page.start("");
    // Each request, and the message that answers it -- with what was asked
    // or with why not (jsdom can draw no picture), but answered: the Studio
    // waits for nothing a bridge does not list.
    const asks: Record<
      Exclude<CanvasRequest, "quickPreview">,
      { ask: ValCanvasStudioMessage; answer: ValCanvasPageMessage["type"] }
    > = {
      readPage: {
        ask: { val: VAL_CANVAS_MESSAGE, type: "readPage", requestId: "c1" },
        answer: "pageRead",
      },
      screenshotPage: {
        ask: {
          val: VAL_CANVAS_MESSAGE,
          type: "screenshotPage",
          requestId: "c2",
        },
        answer: "pageScreenshot",
      },
      readPageLog: {
        ask: { val: VAL_CANVAS_MESSAGE, type: "readPageLog", requestId: "c3" },
        answer: "pageLogRead",
      },
      render: {
        // Nothing on this page waits for its content: written at once.
        ask: {
          val: VAL_CANVAS_MESSAGE,
          type: "render",
          id: "r-a-1",
          seq: null,
        },
        answer: "rendered",
      },
      editInline: {
        // Nothing offered, so nothing to edit: said, not left unanswered.
        ask: {
          val: VAL_CANVAS_MESSAGE,
          type: "editInline",
          requestId: "e1",
          candidates: [],
        },
        answer: "inlineEditUnavailable",
      },
      // Every action of `interact` is a capability of its own: answered,
      // here with why not (nothing on this page matches) or once settled.
      "interact:settle": {
        ask: {
          val: VAL_CANVAS_MESSAGE,
          type: "interact",
          requestId: "i1",
          action: { kind: "settle" },
          timeoutMs: 0,
        },
        answer: "interacted",
      },
      "interact:click": {
        ask: {
          val: VAL_CANVAS_MESSAGE,
          type: "interact",
          requestId: "i2",
          action: { kind: "click", selector: "#nothing-here" },
        },
        answer: "interacted",
      },
      "interact:type": {
        ask: {
          val: VAL_CANVAS_MESSAGE,
          type: "interact",
          requestId: "i3",
          action: { kind: "type", selector: "#nothing-here", text: "x" },
        },
        answer: "interacted",
      },
      "interact:press": {
        ask: {
          val: VAL_CANVAS_MESSAGE,
          type: "interact",
          requestId: "i4",
          action: { kind: "press", selector: "#nothing-here", key: "Enter" },
        },
        answer: "interacted",
      },
      "interact:release": {
        ask: {
          val: VAL_CANVAS_MESSAGE,
          type: "interact",
          requestId: "i5",
          action: { kind: "release", hold: "no-such-hold", allow: false },
        },
        answer: "interacted",
      },
    };
    for (const request of CAPABILITIES) {
      if (request === "quickPreview") throw new Error("not answered here");
      const { ask, answer } = asks[request];
      page.tell(ask);
      // This request's own answer, where it has an id: several share a type.
      const asked: unknown = Reflect.get(ask, "requestId");
      await waitFor(() =>
        expect(
          page
            .posted()
            .some(
              (message) =>
                message.type === answer &&
                (asked === undefined ||
                  Reflect.get(message, "requestId") === asked),
            ),
        ).toBe(true),
      );
    }
  });

  describe("render ids", () => {
    it("writes a render on the page, and says so, when nothing on it waits", () => {
      page.start("");
      page.tell({
        val: VAL_CANVAS_MESSAGE,
        type: "render",
        id: "r-a-1",
        seq: 3,
      });
      expect(page.posted()).toContainEqual({
        val: VAL_CANVAS_MESSAGE,
        type: "rendered",
        id: "r-a-1",
      });
      expect(readRendered(document)).toBe("r-a-1");
    });

    it("waits for the page to say it shows the change, where the page takes it", () => {
      // As a provider on the page takes it, while its own content catches up.
      const taken: unknown[] = [];
      const take = (event: Event) => {
        event.preventDefault();
        taken.push(event instanceof CustomEvent ? event.detail : null);
      };
      window.addEventListener(VAL_RENDER_EVENT, take);
      try {
        page.start("");
        page.tell({
          val: VAL_CANVAS_MESSAGE,
          type: "render",
          id: "r-a-2",
          seq: 5,
        });
        expect(taken).toEqual([{ id: "r-a-2", seq: 5 }]);
        expect(readRendered(document)).toBeNull();
        expect(page.of("rendered")).toEqual([]);
        window.dispatchEvent(
          new CustomEvent(VAL_RENDER_SHOWN_EVENT, { detail: { id: "r-a-2" } }),
        );
        expect(readRendered(document)).toBe("r-a-2");
        expect(page.of("rendered")).toEqual([
          { val: VAL_CANVAS_MESSAGE, type: "rendered", id: "r-a-2" },
        ]);
      } finally {
        window.removeEventListener(VAL_RENDER_EVENT, take);
      }
    });

    it("keeps the latest change it shows, whatever arrives late", () => {
      page.start("");
      page.tell({
        val: VAL_CANVAS_MESSAGE,
        type: "render",
        id: "r-a-9",
        seq: null,
      });
      page.tell({
        val: VAL_CANVAS_MESSAGE,
        type: "render",
        id: "r-a-8",
        seq: null,
      });
      expect(readRendered(document)).toBe("r-a-9");
    });

    it("takes a render from nobody but its parent", () => {
      page.start("");
      page.tell(
        { val: VAL_CANVAS_MESSAGE, type: "render", id: "r-a-3", seq: null },
        ELSEWHERE,
      );
      expect(readRendered(document)).toBeNull();
    });
  });

  it("answers readPageLog with what went wrong on the page", async () => {
    const printed = jest.spyOn(console, "error").mockImplementation(() => {});
    page.start("");
    // As the page's own code would: this is the page's log, not Val's.
    console.error("Hero failed to render");
    // The page's own console still printed it.
    expect(printed).toHaveBeenCalledWith("Hero failed to render");
    page.tell({
      val: VAL_CANVAS_MESSAGE,
      type: "readPageLog",
      requestId: "l1",
      levels: ["error"],
    });
    await settle();
    expect(page.of("pageLogRead")[0]).toMatchObject({
      requestId: "l1",
      log: {
        entries: [
          { level: "error", source: "console", text: "Hero failed to render" },
        ],
      },
    });
  });

  it("tells what went wrong to nobody but its parent", async () => {
    page.start("");
    page.tell(
      { val: VAL_CANVAS_MESSAGE, type: "readPageLog", requestId: "l2" },
      ELSEWHERE,
    );
    await settle();
    expect(page.of("pageLogRead")).toEqual([]);
  });

  it("counts what went wrong in every readPage answer", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => {});
    page.start("");
    console.warn("Deprecated prop");
    page.tell({ val: VAL_CANVAS_MESSAGE, type: "readPage", requestId: "r3" });
    await settle();
    expect(page.of("pageRead")[0]).toMatchObject({
      snapshot: { log: { errors: 0, warnings: 1, failedRequests: 0 } },
    });
  });

  it("relays a page's own word that the code changed", () => {
    const people = modulePath("/content/people.val.ts");
    page.start("");
    window.dispatchEvent(
      new CustomEvent("val-overlay-spa", {
        detail: { type: "codeChanged", modules: [people] },
      }),
    );
    expect(page.of("codeChanged")).toEqual([
      { val: VAL_CANVAS_MESSAGE, type: "codeChanged", modules: [people] },
    ]);
  });

  it("hands a pinch and a ctrl+wheel to the Studio, and leaves a plain wheel", () => {
    page.start("");
    const plain = new WheelEvent("wheel", { deltaY: 30, cancelable: true });
    document.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);
    expect(page.of("zoom")).toEqual([]);
    const zoom = new WheelEvent("wheel", {
      deltaY: 30,
      ctrlKey: true,
      clientX: 10,
      clientY: 20,
      cancelable: true,
    });
    document.dispatchEvent(zoom);
    expect(zoom.defaultPrevented).toBe(true);
    expect(page.of("zoom")).toEqual([
      {
        val: VAL_CANVAS_MESSAGE,
        type: "zoom",
        factor: 0.9,
        center: { x: 10, y: 20 },
      },
    ]);
  });
});
