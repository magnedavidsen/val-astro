/**
 * @jest-environment jsdom
 */
import {
  INLINE_EDITOR_ATTRIBUTE,
  VAL_CANVAS_MESSAGE,
  type ValCanvasStudioMessage,
} from "@valbuild/shared/client";
import { canvasPage, ELSEWHERE } from "./testKit";

/**
 * Editing a field on the page itself: the Studio answers a pick with
 * `editInline`, the page puts the caret in the element that shows the field
 * (`inlineEditing.ts`, which every binding runs), and what is typed goes back
 * as the field's whole value. Ported from
 * `packages/tanstack/src/canvasBridgeInlineEdit.test.tsx`.
 */
describe("the canvas bridge editing a field on the page", () => {
  const page = canvasPage();

  const TITLE = '/content/page.val.ts?p="title"';
  const HREF = '/content/page.val.ts?p="href"';

  beforeEach(() => {
    // jsdom lays nothing out: every element is on the page unless hidden.
    page.replace(Element.prototype, "getClientRects", function (this: Element) {
      const hidden =
        this instanceof HTMLElement && this.style.display === "none";
      return hidden ? [] : [{}];
    });
  });

  const click = (element: Element | null) => {
    if (element === null) throw new Error("nothing to click");
    element.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
  };
  const editInline = (
    candidates: Extract<
      ValCanvasStudioMessage,
      { type: "editInline" }
    >["candidates"],
    requestId = "r1",
  ) =>
    page.tell({
      val: VAL_CANVAS_MESSAGE,
      type: "editInline",
      requestId,
      candidates,
    });
  const editor = () =>
    document.querySelector<HTMLElement>(`[${INLINE_EDITOR_ATTRIBUTE}]`);
  const type = (text: string) => {
    const copy = editor();
    if (copy === null) throw new Error("nothing is being edited");
    copy.textContent = text;
    copy.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const select = () =>
    page.tell({ val: VAL_CANVAS_MESSAGE, type: "setPicking", picking: true });

  const start = () =>
    page.start(
      `<a href="/people" data-val-path='${TITLE},${HREF}'>Our people</a>
       <p data-val-path='${HREF}'>Read more at /people today</p>`,
    );
  const link = () => document.querySelector("a");

  it("edits the field the clicked element shows, and says which", () => {
    start();
    select();
    click(link());
    expect(page.of("clicked")).toHaveLength(1);
    // The link carries two fields. Its text is one of them, and that is the
    // one a caret in it edits.
    editInline([
      { path: HREF, kind: "string", value: "/people" },
      { path: TITLE, kind: "string", value: "Our people" },
    ]);
    expect(page.of("inlineEditStarted")).toEqual([
      {
        val: VAL_CANVAS_MESSAGE,
        type: "inlineEditStarted",
        requestId: "r1",
        path: TITLE,
      },
    ]);
    expect(editor()?.textContent).toBe("Our people");
  });

  it("sends what is typed, whole, and says when it ends", () => {
    start();
    select();
    click(link());
    editInline([{ path: TITLE, kind: "string", value: "Our people" }]);
    type("Our team");
    expect(page.of("inlineEdit")).toEqual([
      {
        val: VAL_CANVAS_MESSAGE,
        type: "inlineEdit",
        path: TITLE,
        value: "Our team",
      },
    ]);
    page.tell({ val: VAL_CANVAS_MESSAGE, type: "stopInlineEdit" });
    expect(page.of("inlineEditEnded")).toEqual([
      { val: VAL_CANVAS_MESSAGE, type: "inlineEditEnded", path: TITLE },
    ]);
  });

  it("says so when no element shows the field and nothing else", () => {
    start();
    // On the page, but inside a sentence: not the element's to type.
    editInline([{ path: HREF, kind: "string", value: "/people" }], "r2");
    expect(page.of("inlineEditUnavailable")).toEqual([
      {
        val: VAL_CANVAS_MESSAGE,
        type: "inlineEditUnavailable",
        requestId: "r2",
      },
    ]);
    expect(editor()).toBeNull();
  });

  it("a click in the field being typed in is neither a pick nor the page's", () => {
    start();
    select();
    click(link());
    editInline([{ path: TITLE, kind: "string", value: "Our people" }]);
    const copy = editor();
    if (copy === null) throw new Error("nothing is being edited");
    const pageClicks = jest.fn();
    document.body.addEventListener("click", pageClicks);
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    copy.dispatchEvent(event);
    document.body.removeEventListener("click", pageClicks);
    // Still the one pick that started it, the link was not followed, and
    // nothing of the page's heard it.
    expect(page.of("clicked")).toHaveLength(1);
    expect(event.defaultPrevented).toBe(true);
    expect(pageClicks).not.toHaveBeenCalled();
  });

  it("Esc ends the edit, not Select", () => {
    start();
    select();
    click(link());
    editInline([{ path: TITLE, kind: "string", value: "Our people" }]);
    editor()?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(page.of("inlineEditEnded")).toHaveLength(1);
    expect(page.of("pickingStopped")).toEqual([]);
  });

  it("the next edit takes over from the last", () => {
    page.start(
      `<h1 data-val-path='${TITLE}'>Our people</h1><h2 data-val-path='${HREF}'>Since 2012</h2>`,
    );
    select();
    click(document.querySelector("h1"));
    editInline([{ path: TITLE, kind: "string", value: "Our people" }], "r1");
    type("Our team");
    editInline([{ path: HREF, kind: "string", value: "Since 2012" }], "r2");
    // The first ended and gave its element back, before the second began.
    expect(
      page
        .posted()
        .filter((message) => message.type.startsWith("inlineEdit"))
        .map((message) => message.type),
    ).toEqual([
      "inlineEditStarted",
      "inlineEdit",
      "inlineEditEnded",
      "inlineEditStarted",
    ]);
    expect(
      document.querySelectorAll(`[${INLINE_EDITOR_ATTRIBUTE}]`),
    ).toHaveLength(1);
    expect(editor()?.textContent).toBe("Since 2012");
  });

  it("edits for nobody but its parent, the Studio here", () => {
    start();
    editInline([{ path: TITLE, kind: "string", value: "Our people" }]);
    expect(editor()).not.toBeNull();
    page.tell({ val: VAL_CANVAS_MESSAGE, type: "stopInlineEdit" });
    page.forget();
    page.tell(
      {
        val: VAL_CANVAS_MESSAGE,
        type: "editInline",
        requestId: "r9",
        candidates: [{ path: TITLE, kind: "string", value: "Our people" }],
      },
      ELSEWHERE,
    );
    expect(
      page.posted().filter((message) => message.type.startsWith("inlineEdit")),
    ).toEqual([]);
  });

  it("gives the page its element back when the bridge stops", () => {
    const stop = start();
    editInline([{ path: TITLE, kind: "string", value: "Our people" }]);
    expect(editor()).not.toBeNull();
    stop();
    expect(editor()).toBeNull();
    expect(link()?.textContent).toBe("Our people");
  });

  describe("a richtext", () => {
    const BODY = '/content/page.val.ts?p="body"';
    const body = [{ tag: "p", children: ["We are forty people."] }];
    const bold = [
      {
        tag: "p",
        children: [
          "We are ",
          { tag: "span", styles: ["bold"], children: ["forty"] },
          " people.",
        ],
      },
    ];
    const richtextPage = () =>
      page.start(
        `<div data-val-path='${BODY}'><p>We are forty people.</p></div>`,
      );

    it("shows what one of the Studio's controls made of the text", () => {
      richtextPage();
      editInline([{ path: BODY, kind: "richtext", value: body }]);
      page.tell({
        val: VAL_CANVAS_MESSAGE,
        type: "applyInlineEdit",
        path: BODY,
        value: bold,
        selection: {
          anchor: { block: 0, offset: 7 },
          head: { block: 0, offset: 12 },
        },
      });
      expect(editor()?.querySelector("span")?.textContent).toBe("forty");
      expect(document.getSelection()?.toString()).toBe("forty");
      // The Studio made it: the page does not send it back.
      expect(page.of("inlineEdit")).toEqual([]);
    });

    it("...for nobody but its parent, and only in the text being edited", () => {
      richtextPage();
      editInline([{ path: BODY, kind: "richtext", value: body }]);
      const apply: ValCanvasStudioMessage = {
        val: VAL_CANVAS_MESSAGE,
        type: "applyInlineEdit",
        path: BODY,
        value: bold,
        selection: null,
      };
      page.tell(apply, ELSEWHERE);
      expect(editor()?.querySelector("span")).toBeNull();
      page.tell({ ...apply, path: TITLE });
      expect(editor()?.querySelector("span")).toBeNull();
      page.tell(apply);
      expect(editor()?.querySelector("span")).not.toBeNull();
    });

    it("types what comes next with the marks a control pressed with only a caret asked for", () => {
      richtextPage();
      editInline([{ path: BODY, kind: "richtext", value: body }]);
      const mark: ValCanvasStudioMessage = {
        val: VAL_CANVAS_MESSAGE,
        type: "markInlineEdit",
        path: BODY,
        styles: ["bold"],
        // The caret at the end, where an edit no click asked for starts.
        selection: {
          anchor: { block: 0, offset: 20 },
          head: { block: 0, offset: 20 },
        },
      };
      const typeX = () =>
        editor()?.dispatchEvent(
          new InputEvent("beforeinput", {
            inputType: "insertText",
            data: "x",
            bubbles: true,
            cancelable: true,
          }),
        );
      // From nobody but the Studio, and for nothing but the text being edited.
      page.tell(mark, ELSEWHERE);
      page.tell({ ...mark, path: TITLE });
      expect(typeX()).toBe(true);
      expect(editor()?.querySelector("span")).toBeNull();
      page.tell(mark);
      expect(typeX()).toBe(false);
      expect(editor()?.querySelector("span")?.textContent).toBe("x");
    });
  });

  describe("a click that starts the edit by itself", () => {
    /** The Studio saying ahead of a click what the page's texts hold. */
    const textFields = (
      editable: Extract<
        ValCanvasStudioMessage,
        { type: "textFields" }
      >["editable"],
      from?: typeof ELSEWHERE,
    ) =>
      page.tell(
        {
          val: VAL_CANVAS_MESSAGE,
          type: "textFields",
          editing: true,
          editable,
          empty: [],
        },
        from,
      );

    it("starts in the click, with no round trip, when the Studio said what the text holds", () => {
      start();
      select();
      textFields([{ path: TITLE, kind: "string", value: "Our people" }]);
      click(link());
      expect(page.of("clicked")).toEqual([]);
      expect(page.of("inlineEditStarted")).toEqual([
        {
          val: VAL_CANVAS_MESSAGE,
          type: "inlineEditStarted",
          requestId: null,
          path: TITLE,
        },
      ]);
      expect(editor()?.textContent).toBe("Our people");
    });

    it("asks, as for any pick, when the text is not what the Studio last said", () => {
      start();
      select();
      textFields([{ path: TITLE, kind: "string", value: "Our team" }]);
      click(link());
      expect(page.of("inlineEditStarted")).toEqual([]);
      expect(page.of("clicked")).toHaveLength(1);
      expect(editor()).toBeNull();
    });

    it("takes what the texts hold from nobody but the Studio here", () => {
      start();
      select();
      textFields(
        [{ path: TITLE, kind: "string", value: "Our people" }],
        ELSEWHERE,
      );
      click(link());
      expect(page.of("inlineEditStarted")).toEqual([]);
      expect(page.of("clicked")).toHaveLength(1);
    });

    it("leaves the caret where a later click put it, whatever answer is still on its way", () => {
      start();
      select();
      textFields([{ path: TITLE, kind: "string", value: "Our people" }]);
      click(link());
      // The answer to a click from before it.
      editInline([{ path: HREF, kind: "string", value: "/people" }], "late");
      expect(page.of("inlineEditUnavailable")).toEqual([
        {
          val: VAL_CANVAS_MESSAGE,
          type: "inlineEditUnavailable",
          requestId: "late",
        },
      ]);
      expect(editor()?.textContent).toBe("Our people");
      expect(page.of("inlineEditEnded")).toEqual([]);
    });
  });
});
