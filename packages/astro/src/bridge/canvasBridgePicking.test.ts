/**
 * @jest-environment jsdom
 */
import {
  VAL_CANVAS_MESSAGE,
  type ValCanvasStudioMessage,
} from "@valbuild/shared/client";
import { canvasPage, ELSEWHERE } from "./testKit";

/**
 * Picking: a field Val tagged (`setPicking`), and ANY element
 * (`pickElements`). The page picks with its own elements, which only it can
 * reach, and what crosses back is the paths, or the element described. The
 * second half is ported from
 * `packages/tanstack/src/canvasBridgePicking.test.tsx`.
 */
describe("the canvas bridge picking", () => {
  const page = canvasPage();
  const TITLE = '/content/page.val.ts?p="title"';

  const click = (element: Element | null, init: MouseEventInit = {}) => {
    if (element === null) throw new Error("nothing to click");
    const event = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      ...init,
    });
    element.dispatchEvent(event);
    return event;
  };

  describe("a field", () => {
    const html = `<a href="/people" data-val-path='${TITLE}'><span>Our people</span></a>`;

    it("leaves a click to the page until Select is on", () => {
      page.start(html);
      const event = click(document.querySelector("span"));
      expect(event.defaultPrevented).toBe(false);
      expect(page.of("clicked")).toEqual([]);
    });

    it("takes the click from the page, and says which fields were clicked", () => {
      page.start(html);
      const pageClicks = jest.fn();
      document.querySelector("a")?.addEventListener("click", pageClicks);
      page.tell({ val: VAL_CANVAS_MESSAGE, type: "setPicking", picking: true });
      const event = click(document.querySelector("span"));
      // The link is not followed, and nothing of the page's heard it.
      expect(event.defaultPrevented).toBe(true);
      expect(pageClicks).not.toHaveBeenCalled();
      expect(page.of("clicked")).toEqual([
        { val: VAL_CANVAS_MESSAGE, type: "clicked", paths: [TITLE] },
      ]);
    });

    it("Esc on the page ends Select", () => {
      page.start(html);
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      expect(page.of("pickingStopped")).toEqual([]);
      page.tell({ val: VAL_CANVAS_MESSAGE, type: "setPicking", picking: true });
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      expect(page.of("pickingStopped")).toHaveLength(1);
    });
  });

  describe("any element", () => {
    const pickElements = (
      over: Partial<Extract<ValCanvasStudioMessage, { type: "pickElements" }>>,
    ) =>
      page.tell({
        val: VAL_CANVAS_MESSAGE,
        type: "pickElements",
        enabled: true,
        active: false,
        modifier: "alt",
        keepPicked: true,
        ...over,
      });
    const html = `<section><h2 class="mb-6">Worn for years</h2></section>`;

    it("does nothing until the studio asks", () => {
      page.start(html);
      click(document.querySelector("h2"), { altKey: true });
      expect(page.of("elementPicked")).toEqual([]);
    });

    it("picks an element Val never tagged, described, and the page never sees the click", () => {
      page.start(html);
      const heading = document.querySelector("h2");
      const pageClicks = jest.fn();
      heading?.addEventListener("click", pageClicks);
      pickElements({});
      click(heading, { altKey: true });
      expect(page.of("elementPicked")).toEqual([
        {
          val: VAL_CANVAS_MESSAGE,
          type: "elementPicked",
          element: expect.objectContaining({
            tag: "h2",
            text: "Worn for years",
            classes: ["mb-6"],
          }),
        },
      ]);
      expect(pageClicks).not.toHaveBeenCalled();
    });

    it("picks with the modifier the studio last said", () => {
      page.start(html);
      pickElements({});
      pickElements({ modifier: "shift" });
      click(document.querySelector("h2"), { altKey: true });
      expect(page.of("elementPicked")).toEqual([]);
      click(document.querySelector("h2"), { shiftKey: true });
      expect(page.of("elementPicked")).toHaveLength(1);
    });

    it("stops when the studio says, and Esc ends Select", () => {
      page.start(`<p>Hello</p>`);
      pickElements({ active: true });
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      expect(page.posted()).toContainEqual({
        val: VAL_CANVAS_MESSAGE,
        type: "elementPickingStopped",
      });
      pickElements({ enabled: false });
      click(document.querySelector("p"), { altKey: true });
      expect(page.of("elementPicked")).toEqual([]);
      expect(document.querySelector("[data-val-picker]")).toBeNull();
    });

    it("leaves nothing of the picker on the page when the bridge stops", () => {
      const stop = page.start(html);
      pickElements({ active: true });
      click(document.querySelector("h2"));
      expect(page.of("elementPicked")).toHaveLength(1);
      stop();
      expect(document.querySelector("[data-val-picker]")).toBeNull();
      click(document.querySelector("h2"));
      expect(page.of("elementPicked")).toHaveLength(1);
    });
  });

  it("hears only messages that are the canvas's", () => {
    page.start(`<p data-val-path='${TITLE}'>Hello</p>`);
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "setPicking", picking: true },
        ...ELSEWHERE,
      }),
    );
    click(document.querySelector("p"));
    expect(page.of("clicked")).toEqual([]);
  });
});
