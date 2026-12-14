/**
 * @jest-environment jsdom
 */
import {
  EMPTY_TEXT_ATTRIBUTE,
  VAL_CANVAS_EDITING_ATTRIBUTE,
  VAL_CANVAS_MESSAGE,
} from "@valbuild/shared/client";
import { OUTLINES_ATTRIBUTE } from "./outlines";
import { canvasPage, taggedContent } from "./testKit";

/**
 * Which tagged elements the page reports to the studio. Ported from
 * `packages/tanstack/src/canvasBridgeElements.test.tsx`.
 *
 * The report is what the studio's "On this page" column is built from, so an
 * element missing from it is a field missing from the column. The rule pinned
 * here: an element with no BOX is not on the page, and an element with an EMPTY
 * box is.
 */
describe("the canvas bridge reporting what is on the page", () => {
  const SHOWN = '/content/page.val.ts?p="title"';
  const EMPTIED = '/content/page.val.ts?p="link"."label"';
  const SHARED = '/content/page.val.ts?p="link"."href"';
  const HIDDEN = '/content/page.val.ts?p="mobileOnly"';

  const page = canvasPage();

  beforeEach(() => {
    page.framesAtOnce();
    /*
     * jsdom has no layout, so every element has no box and a zero rect. Give
     * each one the layout it would have in a browser: a hidden one has no
     * client rects at all, an emptied one has a single 0x0 rect, and the rest
     * have a real one.
     */
    const zero = { top: 0, left: 0, width: 0, height: 0 };
    const real = { top: 10, left: 10, width: 100, height: 20 };
    page.replace(Element.prototype, "getClientRects", function (this: Element) {
      const paths = this.getAttribute("data-val-path") ?? "";
      if (paths === HIDDEN) return [];
      return [paths.includes(EMPTIED) ? zero : real];
    });
    page.replace(
      Element.prototype,
      "getBoundingClientRect",
      function (this: Element) {
        const paths = this.getAttribute("data-val-path") ?? "";
        return paths === "" || paths.includes(EMPTIED) ? zero : real;
      },
    );
  });

  function reportedPaths(): string[] {
    const last = page.of("elements").at(-1);
    return last ? last.elements.flatMap((element) => element.paths) : [];
  }

  it("reports an emptied element, and every path on it", () => {
    page.start(
      `<h1 data-val-path='${SHOWN}'>Title</h1>
       <a data-val-path='${SHARED},${EMPTIED}' href="/somewhere"></a>
       <nav data-val-path='${HIDDEN}'>Only on a phone</nav>`,
    );
    expect(reportedPaths()).toEqual([SHOWN, SHARED, EMPTIED]);
  });

  it("reports what the server's HTML carried as edit tags", () => {
    const content = taggedContent();
    page.start(
      `<h1>${content.first} ${content.last}</h1><img alt="${content.alt}">`,
    );
    expect(page.of("elements").at(-1)?.elements).toEqual([
      {
        paths: [content.paths.first, content.paths.last],
        rect: { top: 10, left: 10, width: 100, height: 20 },
      },
      {
        paths: [content.paths.alt],
        rect: { top: 10, left: 10, width: 100, height: 20 },
      },
    ]);
    // And the page reads as it was written.
    expect(document.querySelector("h1")?.textContent).toBe("Ada Lovelace");
  });

  it("takes everything it added away when stopped", () => {
    const stop = page.start(`<h1 data-val-path='${EMPTIED}'></h1>`);
    page.tell({
      val: VAL_CANVAS_MESSAGE,
      type: "textFields",
      editing: false,
      editable: [],
      empty: [EMPTIED],
    });
    page.tell({ val: VAL_CANVAS_MESSAGE, type: "setPicking", picking: true });
    expect(document.querySelector(`[${OUTLINES_ATTRIBUTE}]`)).not.toBeNull();
    stop();
    expect(document.querySelector(`[${OUTLINES_ATTRIBUTE}]`)).toBeNull();
    expect(
      document.documentElement.hasAttribute(VAL_CANVAS_EDITING_ATTRIBUTE),
    ).toBe(false);
    expect(document.querySelector(`[${EMPTY_TEXT_ATTRIBUTE}]`)).toBeNull();
    // And it hears nothing more.
    page.forget();
    page.tell({ val: VAL_CANVAS_MESSAGE, type: "rescan" });
    page.tell({ val: VAL_CANVAS_MESSAGE, type: "setPicking", picking: true });
    document.body.insertAdjacentHTML(
      "beforeend",
      `<p data-val-path='${SHOWN}'>More</p>`,
    );
    expect(page.posted()).toEqual([]);
    expect(
      document.documentElement.hasAttribute(VAL_CANVAS_EDITING_ATTRIBUTE),
    ).toBe(false);
  });

  /**
   * And an emptied TEXT, while Select is on, is given a line of room so it
   * can still be pointed at: an emptied heading has no height, and nothing
   * of no height can be clicked. Only what the Studio says is an empty text
   * (`textFields`), never what is empty by nature, and never with Select off.
   */
  describe("an emptied text, while Select is on", () => {
    const emptyTexts = (empty: string[]) =>
      page.tell({
        val: VAL_CANVAS_MESSAGE,
        type: "textFields",
        editing: false,
        editable: [],
        empty,
      });

    it("is given room while Select is on, and has it taken away after", () => {
      page.start(
        `<h1 data-val-path='${EMPTIED}'></h1><img data-val-path='${SHARED}' alt="">`,
      );
      const heading = document.querySelector("h1");
      const image = document.querySelector("img");
      emptyTexts([EMPTIED, SHARED]);
      // Select is off: the page is as it was built.
      expect(heading?.hasAttribute(EMPTY_TEXT_ATTRIBUTE)).toBe(false);
      expect(page.stylesheet()).not.toContain(EMPTY_TEXT_ATTRIBUTE);

      page.tell({ val: VAL_CANVAS_MESSAGE, type: "setPicking", picking: true });
      expect(heading?.getAttribute(EMPTY_TEXT_ATTRIBUTE)).toBe("block");
      expect(page.stylesheet()).toContain(EMPTY_TEXT_ATTRIBUTE);
      // An image is empty by nature, whatever field is on it.
      expect(image?.hasAttribute(EMPTY_TEXT_ATTRIBUTE)).toBe(false);
      // Still reported, so still in the column.
      expect(reportedPaths()).toContain(EMPTIED);

      page.tell({
        val: VAL_CANVAS_MESSAGE,
        type: "setPicking",
        picking: false,
      });
      expect(heading?.hasAttribute(EMPTY_TEXT_ATTRIBUTE)).toBe(false);
      expect(page.stylesheet()).not.toContain(EMPTY_TEXT_ATTRIBUTE);
    });

    it("only when the Studio says the field is an empty text", () => {
      page.start(`<div data-val-path='${EMPTIED}'></div>`);
      page.tell({ val: VAL_CANVAS_MESSAGE, type: "setPicking", picking: true });
      emptyTexts([]);
      // A spacer showing a field that is not an empty text.
      expect(
        document.querySelector("div")?.hasAttribute(EMPTY_TEXT_ATTRIBUTE),
      ).toBe(false);
    });
  });

  describe("the outlines", () => {
    it("are drawn in the colours the Studio says, and around the field it is on", () => {
      page.start(`<h1 data-val-path='${SHOWN}'>Title</h1>`);
      page.tell({
        val: VAL_CANVAS_MESSAGE,
        type: "theme",
        selection: "#ff00aa",
        selectionSoft: "rgba(255, 0, 170, 0.4)",
      });
      page.tell({ val: VAL_CANVAS_MESSAGE, type: "setPicking", picking: true });
      expect(page.stylesheet()).toContain("rgba(255, 0, 170, 0.4)");
      page.tell({
        val: VAL_CANVAS_MESSAGE,
        type: "highlight",
        path: taggedPath(SHOWN),
      });
      // As a whole list item: a path is a prefix of every path below it.
      expect(page.stylesheet()).toContain(
        `[data-val-path=${JSON.stringify(SHOWN)}]`,
      );
      expect(document.querySelector("h1")?.matches(selectorOf(SHOWN))).toBe(
        true,
      );
      page.tell({ val: VAL_CANVAS_MESSAGE, type: "highlight", path: null });
      expect(page.stylesheet()).not.toContain("[data-val-path=");
    });

    it("never in a colour that is more than a colour", () => {
      page.start(`<h1 data-val-path='${SHOWN}'>Title</h1>`);
      page.tell({
        val: VAL_CANVAS_MESSAGE,
        type: "theme",
        selection: "red; } </style><script>alert(1)</script>",
        selectionSoft: "#fff",
      });
      expect(page.stylesheet()).not.toContain("alert");
    });
  });

  /** The path as the page's own splitter hands it out. */
  function taggedPath(path: string) {
    const element = document.querySelector(`[data-val-path='${path}']`);
    const reported = page
      .of("elements")
      .flatMap((message) => message.elements)
      .flatMap((reportedElement) => reportedElement.paths)
      .find((candidate) => candidate === path);
    if (element === null || reported === undefined) {
      throw new Error(`${path} is not on the page`);
    }
    return reported;
  }

  function selectorOf(path: string): string {
    return `[data-val-path=${JSON.stringify(path)}]`;
  }
});
