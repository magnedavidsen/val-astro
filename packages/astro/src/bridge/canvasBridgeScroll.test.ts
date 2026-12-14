/**
 * @jest-environment jsdom
 */
import { VAL_CANVAS_MESSAGE } from "@valbuild/shared/client";
import { canvasPage } from "./testKit";

/**
 * The page is not allowed to scroll the studio. Ported from
 * `packages/tanstack/src/canvasBridgeScroll.test.tsx`.
 *
 * `Element.scrollIntoView` scrolls every scroll container between the element
 * and the viewport, and for a same-origin frame that chain does not stop at the
 * frame -- it continues into the embedder. So this is checked at the boundary
 * where the rule can actually be stated: the page brings its own content into
 * view by hand, and never calls the one API that reaches out of the document.
 */
describe("the canvas bridge bringing a field into view", () => {
  const page = canvasPage();
  let scrollIntoView: jest.Mock;
  let scrolledTo: ScrollToOptions[];

  beforeEach(() => {
    // Installed rather than spied on: jsdom does not implement
    // `scrollIntoView`, so a call to it in the code under test would throw
    // here rather than being caught by an assertion.
    scrollIntoView = jest.fn();
    page.replace(Element.prototype, "scrollIntoView", scrollIntoView);
    scrolledTo = [];
    // jsdom has no scrolling of its own, and `window.scrollTo` is one of the
    // things it refuses outright rather than stubbing.
    page.replace(window, "scrollTo", (options: ScrollToOptions) => {
      scrolledTo.push(options);
    });
    page.framesAtOnce();
  });

  /** The studio asking for the field on the page to be outlined and shown. */
  const highlight = (path: string) => {
    const reported = page
      .of("elements")
      .flatMap((message) => message.elements)
      .flatMap((element) => element.paths)
      .find((candidate) => candidate === path);
    if (reported === undefined) throw new Error(`${path} was not reported`);
    page.tell({
      val: VAL_CANVAS_MESSAGE,
      type: "highlight",
      path: reported,
      scrollIntoView: true,
    });
  };

  it("scrolls this document and never reaches out of the frame", () => {
    const path = '/content/page.val.ts?p="title"';
    // jsdom lays nothing out: on the page, wherever.
    page.replace(Element.prototype, "getClientRects", () => [{}]);
    page.start(`<div data-val-path='${path}'>Title</div>`);

    highlight(path);

    // `scrollIntoView` walks out of the frame and moves the studio's own
    // scrollers; the page brings its content into view by hand instead.
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(scrolledTo).toHaveLength(1);
  });

  it("does nothing at all for a path that is no longer on the page", () => {
    const path = '/content/page.val.ts?p="gone"';
    page.replace(Element.prototype, "getClientRects", () => [{}]);
    page.start(`<div data-val-path='${path}'>Going</div>`);
    document.querySelector("div")?.remove();

    highlight(path);

    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(scrolledTo).toHaveLength(0);
  });
});
