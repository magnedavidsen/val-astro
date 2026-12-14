/**
 * @jest-environment jsdom
 */
import { VAL_CANVAS_MESSAGE, type PageAction } from "@valbuild/shared/client";
import { canvasPage, ELSEWHERE, waitFor } from "./testKit";

/**
 * The Studio using the page (`interact`, the assistant's `interact_page`).
 * What an action does is `interactWithPage`'s, which every binding runs and
 * `packages/tanstack/src/canvasBridgeInteraction.test.tsx` covers action by
 * action; held here is what is this bridge's own: that it hands the action
 * on, answers with which document it is, and does so for the Studio alone.
 *
 * jsdom lays nothing out, so every element is given a box: an element
 * without one is refused, as it should be on a real page.
 */
describe("the canvas bridge, used from the Studio", () => {
  const page = canvasPage();

  beforeEach(() => {
    window.history.replaceState(null, "", "/form?val_canvas=1");
    page.replace(Element.prototype, "getClientRects", () => [
      { x: 0, y: 0, width: 10, height: 10 },
    ]);
  });

  let requests = 0;
  /** Ask the page to do `action`, and wait for what it answers. */
  async function interact(
    action: PageAction,
    extra: { approved?: string } = {},
  ) {
    const requestId = `i${++requests}`;
    page.tell({
      val: VAL_CANVAS_MESSAGE,
      type: "interact",
      requestId,
      action,
      ...extra,
    });
    await waitFor(() =>
      expect(
        page.of("interacted").some((answer) => answer.requestId === requestId),
      ).toBe(true),
    );
    const answer = page
      .of("interacted")
      .find((candidate) => candidate.requestId === requestId);
    if (answer === undefined) throw new Error("no answer");
    return answer;
  }

  const counter = () => {
    page.start(
      `<main><h1>Clicked 0 times</h1><button id="more">More</button></main>`,
    );
    let count = 0;
    document.querySelector("#more")?.addEventListener("click", () => {
      count++;
      const heading = document.querySelector("h1");
      if (heading !== null) heading.textContent = `Clicked ${count} times`;
    });
    return () => count;
  };

  it("asks before a click, dispatching nothing, and names the element", async () => {
    const clicks = counter();
    const { outcome } = await interact({ kind: "click", selector: "#more" });
    expect(outcome).toMatchObject({
      status: "needs-approval",
      approval: {
        kind: "action",
        action: "click",
        page: "/form",
        label: "More",
        role: "button",
        tag: "button",
      },
    });
    expect(clicks()).toBe(0);
  });

  it("clicks once the person allowed it, and answers with the page after the click", async () => {
    const clicks = counter();
    const asked = await interact({ kind: "click", selector: "#more" });
    const fingerprint: unknown = Reflect.get(
      Object(Reflect.get(Object(asked.outcome), "approval")),
      "fingerprint",
    );
    if (typeof fingerprint !== "string") throw new Error("no fingerprint");
    const done = await interact(
      { kind: "click", selector: "#more" },
      { approved: fingerprint },
    );
    expect(clicks()).toBe(1);
    expect(done.outcome).toMatchObject({
      status: "done",
      interaction: {
        did: 'clicked <button#more> "More"',
        before: { url: "/form" },
        after: { url: "/form" },
        snapshot: {
          outline: expect.arrayContaining([
            expect.objectContaining({ text: "Clicked 1 times" }),
          ]),
        },
      },
    });
    // Which document answered: the one that said `ready`.
    expect(done.document).toEqual(expect.any(String));
    expect(done.document).toBe(page.of("ready")[0]?.document);
  });

  it("types into a field", async () => {
    page.start(`<main><label>Name <input id="name"></label></main>`);
    const { outcome } = await interact({
      kind: "type",
      selector: "#name",
      text: "Ada",
    });
    expect(outcome).toMatchObject({ status: "done" });
    expect(document.querySelector<HTMLInputElement>("#name")?.value).toBe(
      "Ada",
    );
  });

  it("does nothing for anyone but its parent", async () => {
    const clicks = counter();
    page.tell(
      {
        val: VAL_CANVAS_MESSAGE,
        type: "interact",
        requestId: "elsewhere",
        action: { kind: "click", selector: "#more" },
      },
      ELSEWHERE,
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(clicks()).toBe(0);
    expect(page.of("interacted")).toEqual([]);
  });
});
