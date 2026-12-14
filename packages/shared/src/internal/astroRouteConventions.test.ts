import { ModuleFilePath, parseAstroRoutePattern } from "@valbuild/core";
import {
  getAstroRouterSourceFolder,
  getPageRouterSourceFolder,
  isAstroPagesFolder,
} from "./getNextAppRouterSourceFolder";
import {
  getPageRouterSitemapTree,
  getPatternFromModuleFilePath,
} from "./getSitemapTree";
import { parseRoutePattern } from "./parseRoutePattern";

describe("getAstroRouterSourceFolder", () => {
  test.each<[string, string | null]>([
    ["/src/pages/_index.val.ts", "/src/pages"],
    ["/src/pages/blog/_[slug].val.ts", "/src/pages"],
    // Astro's pages directory is always `src/pages`.
    ["/pages/_index.val.ts", null],
    ["/src/routes/index.val.ts", null],
    ["/app/page.val.ts", null],
    ["/content/authors.val.ts", null],
    // A module literally called `pages.val.ts` is not a pages folder.
    ["/src/pages.val.ts", null],
  ])("%s -> %p", (moduleFilePath, expected) => {
    expect(getAstroRouterSourceFolder(moduleFilePath as ModuleFilePath)).toBe(
      expected,
    );
  });

  test("getPageRouterSourceFolder answers for it too", () => {
    expect(
      getPageRouterSourceFolder("/src/pages/_index.val.ts" as ModuleFilePath),
    ).toBe("/src/pages");
  });

  test("isAstroPagesFolder only accepts src/pages", () => {
    expect(isAstroPagesFolder("/src/pages")).toBe(true);
    expect(isAstroPagesFolder("/pages")).toBe(false);
    expect(isAstroPagesFolder("/src/routes")).toBe(false);
    expect(isAstroPagesFolder("/app")).toBe(false);
  });
});

describe("getPatternFromModuleFilePath for astro pages", () => {
  const CASES: [string, string][] = [
    ["/src/pages/_index.val.ts", ""],
    ["/src/pages/about/_index.val.ts", "/about"],
    ["/src/pages/_about.val.ts", "/about"],
    ["/src/pages/blog/_[slug].val.ts", "/blog/[slug]"],
    ["/src/pages/docs/_[...path].val.ts", "/docs/[[...path]]"],
    ["/src/pages/[lang]/_index.val.ts", "/[lang]"],
  ];

  test.each(CASES)("%s -> %s", (moduleFilePath, expected) => {
    expect(getPatternFromModuleFilePath(moduleFilePath, "/src/pages")).toBe(
      expected,
    );
  });

  /*
   * The Studio's key inputs are built from this pattern and the keys are
   * validated against core's. Two readings of the conventions would let the
   * Studio ask for a key that validation then refuses.
   */
  test.each(CASES)("%s agrees with the router's own parser", (path) => {
    expect(
      parseRoutePattern(getPatternFromModuleFilePath(path, "/src/pages")),
    ).toEqual(parseRoutePattern(`/${parseAstroRoutePattern(path).join("/")}`));
  });

  test("the pattern parses into the same vocabulary the Next one does", () => {
    expect(
      parseRoutePattern(
        getPatternFromModuleFilePath(
          "/src/pages/blog/_[slug].val.ts",
          "/src/pages",
        ),
      ),
    ).toEqual([
      { type: "literal", name: "blog" },
      { type: "string-param", paramName: "slug", optional: false },
    ]);
    expect(
      parseRoutePattern(
        getPatternFromModuleFilePath(
          "/src/pages/docs/_[...path].val.ts",
          "/src/pages",
        ),
      ),
    ).toEqual([
      { type: "literal", name: "docs" },
      { type: "array-param", paramName: "path", optional: true },
    ]);
  });
});

describe("getPageRouterSitemapTree with astro pages", () => {
  test("builds the same shape of tree from astro module paths", () => {
    const sitemap = getPageRouterSitemapTree("/src/pages", [
      { urlPath: "/", moduleFilePath: "/src/pages/_index.val.ts" },
      {
        urlPath: "/blog/hello",
        moduleFilePath: "/src/pages/blog/_[slug].val.ts",
      },
      {
        urlPath: "/blog/world",
        moduleFilePath: "/src/pages/blog/_[slug].val.ts",
      },
    ]);
    expect(sitemap.page).toEqual({ fullPath: "/" });
    expect(sitemap.pattern).toBe("");
    const blog = sitemap.children[0];
    expect(blog.name).toBe("blog");
    // The pattern is what the Studio offers when adding a page here.
    expect(blog.pattern).toBe("/blog/[slug]");
    expect(blog.children.map((child) => child.name)).toEqual([
      "hello",
      "world",
    ]);
  });
});
