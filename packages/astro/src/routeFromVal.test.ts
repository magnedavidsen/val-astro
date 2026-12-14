import { Internal } from "@valbuild/core";
import { initVal } from "./initVal";
import { valRouteUrl } from "./routeFromVal";

const { s, c, astroRouter } = initVal();

function pathOf(moduleFilePath: string) {
  const valModule = c.define(
    moduleFilePath,
    s.router(astroRouter, s.object({ title: s.string() })),
    {},
  );
  const path = Internal.getValPath(valModule);
  if (path === undefined) {
    throw new Error("a module has a path");
  }
  return path;
}

let logged: jest.SpyInstance;
beforeEach(() => {
  logged = jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  logged.mockRestore();
});

describe("valRouteUrl", () => {
  test.each<[string, Record<string, string | undefined>, string]>([
    ["/src/pages/_index.val.ts", {}, "/"],
    ["/src/pages/_about.val.ts", {}, "/about"],
    ["/src/pages/about/_index.val.ts", {}, "/about"],
    ["/src/pages/blog/_[slug].val.ts", { slug: "hello" }, "/blog/hello"],
    ["/src/pages/[lang]/_index.val.ts", { lang: "nb" }, "/nb"],
    // Astro hands a rest parameter over as one string, slashes and all...
    ["/src/pages/docs/_[...path].val.ts", { path: "a/b" }, "/docs/a/b"],
    // ...and as undefined for the page at the top.
    ["/src/pages/docs/_[...path].val.ts", { path: undefined }, "/docs"],
    ["/src/pages/_[...path].val.ts", { path: undefined }, "/"],
    // A site with its own srcDir: "./web", and "." (the project root).
    ["/web/pages/blog/_[slug].val.ts", { slug: "hello" }, "/blog/hello"],
    ["/web/pages/_index.val.ts", {}, "/"],
    ["/pages/docs/_[...path].val.ts", { path: "a/b" }, "/docs/a/b"],
  ])("%s with %p is %s", (moduleFilePath, params, url) => {
    expect(valRouteUrl(pathOf(moduleFilePath), params, "fetchValRoute")).toBe(
      url,
    );
    expect(logged).not.toHaveBeenCalled();
  });

  test("a missing parameter is no page, and says which", () => {
    expect(
      valRouteUrl(
        pathOf("/src/pages/blog/_[slug].val.ts"),
        {},
        "fetchValRoute",
      ),
    ).toBeNull();
    expect(String(logged.mock.calls[0])).toContain("[slug]");
  });

  test("a module outside a pages folder is no page, and says where it belongs", () => {
    expect(
      valRouteUrl(pathOf("/src/content/posts.val.ts"), {}, "fetchValRoute"),
    ).toBeNull();
    expect(String(logged.mock.calls[0])).toContain("/src/pages");
  });
});
