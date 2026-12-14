/**
 * @jest-environment jsdom
 */
import { VERCEL_STEGA_REGEX } from "@vercel/stega";
import { tagStega, watchStega } from "./tagStega";
import { taggedContent } from "./testKit";

/**
 * Edit tags in server-rendered HTML, moved to `data-val-path`: what
 * `autoTagJSX` does for React as the elements are made, done here on the
 * page Astro sent.
 */
describe("tagging server-rendered content", () => {
  const content = taggedContent();
  const { paths } = content;
  const hasTag = (value: string | null | undefined) =>
    (value ?? "").match(VERCEL_STEGA_REGEX) !== null;
  /** Long enough for an animation frame, and for another if one was asked for. */
  const frames = () => new Promise((resolve) => setTimeout(resolve, 100));

  afterEach(() => {
    document.body.innerHTML = "";
    jest.restoreAllMocks();
  });

  it("the content under test carries edit tags", () => {
    expect(hasTag(content.first)).toBe(true);
  });

  it("tags the element a text is in, and takes the tag out of the text", () => {
    document.body.innerHTML = `<h1>${content.first}</h1>`;
    tagStega();
    const heading = document.querySelector("h1");
    expect(heading?.getAttribute("data-val-path")).toBe(paths.first);
    expect(heading?.textContent).toBe("Ada");
  });

  it("finds every field in one text", () => {
    document.body.innerHTML = `<p>By ${content.first} ${content.last}, ${content.first} for short</p>`;
    tagStega();
    const paragraph = document.querySelector("p");
    // Both, each once, joined as `autoTagJSX` joins them.
    expect(paragraph?.getAttribute("data-val-path")).toBe(
      `${paths.first},${paths.last}`,
    );
    expect(paragraph?.textContent).toBe("By Ada Lovelace, Ada for short");
  });

  it("tags the element an attribute is on", () => {
    document.body.innerHTML = `<figure><img alt="${content.alt}" title="${content.first}"><input value="${content.last}" placeholder="${content.first}"></figure>`;
    tagStega();
    const image = document.querySelector("img");
    expect(image?.getAttribute("data-val-path")).toBe(
      `${paths.alt},${paths.first}`,
    );
    expect(image?.getAttribute("alt")).toBe("A portrait");
    expect(image?.getAttribute("title")).toBe("Ada");
    const input = document.querySelector("input");
    expect(input?.getAttribute("data-val-path")).toBe(
      `${paths.last},${paths.first}`,
    );
    expect(input?.value).toBe("Lovelace");
    // The element's own, not the one around it.
    expect(
      document.querySelector("figure")?.hasAttribute("data-val-path"),
    ).toBe(false);
  });

  it("adds to the paths an element has, and none twice", () => {
    const other = '/content/page.val.ts?p="href"';
    document.body.innerHTML = `<a href="/ada" data-val-path='${other},${paths.first}'>${content.first} ${content.last}</a>`;
    tagStega();
    tagStega();
    expect(document.querySelector("a")?.getAttribute("data-val-path")).toBe(
      `${other},${paths.first},${paths.last}`,
    );
  });

  it("leaves what is not the page's text as it is", () => {
    document.body.innerHTML = `<script type="application/ld+json">{"name":"${content.first}"}</script><style>.a::after { content: "${content.first}"; }</style><noscript>${content.first}</noscript>`;
    tagStega();
    expect(document.querySelector("[data-val-path]")).toBeNull();
    expect(hasTag(document.querySelector("script")?.textContent)).toBe(true);
    expect(hasTag(document.querySelector("style")?.textContent)).toBe(true);
  });

  it("tags within a part of the page only, when given one", () => {
    document.body.innerHTML = `<main><p>${content.first}</p></main><footer><p>${content.last}</p></footer>`;
    const main = document.querySelector("main");
    if (main === null) throw new Error("no main");
    tagStega(main);
    expect(document.querySelectorAll("[data-val-path]")).toHaveLength(1);
    expect(hasTag(document.querySelector("footer")?.textContent)).toBe(true);
  });

  describe("in a framework island", () => {
    it("tags the element and leaves the text until the island has hydrated", () => {
      document.body.innerHTML = `<astro-island ssr><h2 title="${content.last}">${content.first}</h2></astro-island>`;
      tagStega();
      const heading = document.querySelector("h2");
      expect(heading?.getAttribute("data-val-path")).toBe(
        `${paths.last},${paths.first}`,
      );
      // As the framework will render it: anything else is a mismatch.
      expect(heading?.textContent).toBe(content.first);
      expect(heading?.getAttribute("title")).toBe(content.last);

      // Astro takes `ssr` off once the island has hydrated.
      document.querySelector("astro-island")?.removeAttribute("ssr");
      tagStega();
      expect(heading?.textContent).toBe("Ada");
      expect(heading?.getAttribute("title")).toBe("Lovelace");
      expect(heading?.getAttribute("data-val-path")).toBe(
        `${paths.last},${paths.first}`,
      );
    });
  });

  describe("watching the page", () => {
    it("tags what is there, and what is added or changed after", async () => {
      document.body.innerHTML = `<h1>${content.first}</h1><p id="later"></p><img alt="">`;
      const stop = watchStega();
      try {
        expect(document.querySelector("h1")?.textContent).toBe("Ada");
        const later = document.querySelector("#later");
        const image = document.querySelector("img");
        if (later === null || image === null) throw new Error("no page");
        // Streamed in, written by a script, set on an element.
        later.textContent = content.last;
        image.setAttribute("alt", content.alt);
        document.body.insertAdjacentHTML(
          "beforeend",
          `<footer><span>${content.first}</span></footer>`,
        );
        await frames();
        expect(later.getAttribute("data-val-path")).toBe(paths.last);
        expect(later.textContent).toBe("Lovelace");
        expect(image.getAttribute("data-val-path")).toBe(paths.alt);
        expect(image.getAttribute("alt")).toBe("A portrait");
        expect(
          document.querySelector("footer span")?.getAttribute("data-val-path"),
        ).toBe(paths.first);
        expect(hasTag(document.body.innerHTML)).toBe(false);
      } finally {
        stop();
      }
    });

    it("cleans an island's text when it has hydrated", async () => {
      document.body.innerHTML = `<astro-island ssr><h2>${content.first}</h2></astro-island>`;
      const stop = watchStega();
      try {
        const heading = document.querySelector("h2");
        expect(heading?.textContent).toBe(content.first);
        document.querySelector("astro-island")?.removeAttribute("ssr");
        await frames();
        expect(heading?.textContent).toBe("Ada");
      } finally {
        stop();
      }
    });

    it("does not answer its own writes", async () => {
      document.body.innerHTML = `<main></main>`;
      const frame = jest.spyOn(window, "requestAnimationFrame");
      const stop = watchStega();
      try {
        document.querySelector("main")?.insertAdjacentHTML(
          "beforeend",
          // Cleaned, and -- in the island -- tagged with its text left alone.
          `<h1 title="${content.last}">${content.first}</h1><astro-island ssr><p>${content.last}</p></astro-island>`,
        );
        await frames();
        expect(document.querySelector("h1")?.textContent).toBe("Ada");
        // One pass for what was added, and none for what that pass wrote.
        expect(frame).toHaveBeenCalledTimes(1);
      } finally {
        stop();
      }
    });

    it("stops", async () => {
      const stop = watchStega();
      stop();
      document.body.innerHTML = `<h1>${content.first}</h1>`;
      await frames();
      expect(document.querySelector("[data-val-path]")).toBeNull();
    });
  });
});
