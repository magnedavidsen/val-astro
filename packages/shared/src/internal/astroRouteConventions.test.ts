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
    // A site with its own srcDir: "./web", "." and "./app".
    ["/web/pages/blog/_[slug].val.ts", "/web/pages"],
    ["/pages/_index.val.ts", "/pages"],
    ["/app/pages/_index.val.ts", "/app/pages"],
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

  test("isAstroPagesFolder accepts the pages folder of any source directory", () => {
    expect(isAstroPagesFolder("/src/pages")).toBe(true);
    expect(isAstroPagesFolder("/web/pages")).toBe(true);
    expect(isAstroPagesFolder("/pages")).toBe(true);
    expect(isAstroPagesFolder("/src/routes")).toBe(false);
    expect(isAstroPagesFolder("/app")).toBe(false);
    expect(isAstroPagesFolder("/src/webpages")).toBe(false);
  });
});

describe("getPageRouterSourceFolder", () => {
  const folder = (path: string, routerId?: string) =>
    getPageRouterSourceFolder(path as ModuleFilePath, routerId);

  test("an astro router module is in its own pages folder, wherever that is", () => {
    expect(folder("/src/pages/_index.val.ts", "astro-router")).toBe(
      "/src/pages",
    );
    expect(folder("/web/pages/_index.val.ts", "astro-router")).toBe(
      "/web/pages",
    );
    // srcDir: "./app" and "./src/routes": the prefix alone reads as Next's
    // and TanStack's folder.
    expect(folder("/app/pages/_index.val.ts", "astro-router")).toBe(
      "/app/pages",
    );
    expect(folder("/src/routes/pages/_index.val.ts", "astro-router")).toBe(
      "/src/routes/pages",
    );
    expect(folder("/src/content/site.val.ts", "astro-router")).toBeNull();
  });

  test("another router's module is never in an astro pages folder", () => {
    expect(folder("/app/pages/page.val.ts", "next-app-router")).toBe("/app");
    expect(folder("/src/pages/page.val.ts", "next-app-router")).toBeNull();
    expect(folder("/content/pages/home.val.ts", "tanstack-router")).toBeNull();
  });

  test("without a router id only the default folders are recognised", () => {
    expect(folder("/src/pages/_index.val.ts")).toBe("/src/pages");
    expect(folder("/app/page.val.ts")).toBe("/app");
    expect(folder("/src/routes/index.val.ts")).toBe("/src/routes");
    // Any project may keep content in a folder called `pages`.
    expect(folder("/content/pages/home.val.ts")).toBeNull();
    expect(folder("/web/pages/_index.val.ts")).toBeNull();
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

  test.each<[string, string, string]>([
    ["/web/pages/_index.val.ts", "/web/pages", ""],
    ["/web/pages/blog/_[slug].val.ts", "/web/pages", "/blog/[slug]"],
    ["/pages/docs/_[...path].val.ts", "/pages", "/docs/[[...path]]"],
    ["/app/pages/_about.val.ts", "/app/pages", "/about"],
  ])(
    "with a custom srcDir, %s in %s -> %s",
    (moduleFilePath, srcFolder, expected) => {
      expect(getPatternFromModuleFilePath(moduleFilePath, srcFolder)).toBe(
        expected,
      );
    },
  );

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
