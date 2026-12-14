import {
  astroRouter,
  getAstroPagesFolder,
  parseAstroRoutePattern,
  validateUrlAgainstPattern,
} from "./router";
import { ModuleFilePath, SourcePath } from "./val";
import { getSourcePathFromRoute } from "./getSourcePathFromRoute";
import { initSchema } from "./initSchema";
import { deserializeSchema } from "./schema/deserialize";

const s = initSchema();

describe("parseAstroRoutePattern", () => {
  test.each<[string, string[]]>([
    // The root route: no segments, which is not the same as "not a route".
    ["/src/pages/_index.val.ts", []],
    ["/src/pages/about/_index.val.ts", ["about"]],
    // A page file and a folder's index are the same route.
    ["/src/pages/_about.val.ts", ["about"]],
    ["/src/pages/blog/_[slug].val.ts", ["blog", "[slug]"]],
    // A rest parameter is optional: Astro's matches zero segments too.
    ["/src/pages/docs/_[...path].val.ts", ["docs", "[[...path]]"]],
    ["/src/pages/[...path]/_index.val.ts", ["[[...path]]"]],
    ["/src/pages/[lang]/_index.val.ts", ["[lang]"]],
    ["/src/pages/[lang]/blog/_[slug].val.ts", ["[lang]", "blog", "[slug]"]],
    // The underscore is for Astro, which would otherwise make the module an
    // endpoint; the pattern is the same without it.
    ["/src/pages/index.val.ts", []],
    ["/src/pages/blog/[slug].val.ts", ["blog", "[slug]"]],
    // Only ONE underscore is the prefix; a second belongs to the name.
    ["/src/pages/__about.val.ts", ["_about"]],
    // `index` is the directory's own route as a FILE name only.
    ["/src/pages/index/_index.val.ts", ["index"]],
    ["/src/pages/index/_about.val.ts", ["index", "about"]],
    // .tsx / .js / .jsx module files are routes too.
    ["/src/pages/blog/_[slug].val.tsx", ["blog", "[slug]"]],
    ["/src/pages/blog/_[slug].val.js", ["blog", "[slug]"]],
    ["/src/pages/blog/_[slug].val.jsx", ["blog", "[slug]"]],
  ])("%s -> %p", (moduleFilePath, expected) => {
    expect(parseAstroRoutePattern(moduleFilePath)).toEqual(expected);
  });

  /*
   * A site may set `srcDir`, and then routes from `<srcDir>/pages`. The
   * router is handed a path and no configuration, so the source directory is
   * whatever is before the first folder named `pages`.
   */
  test.each<[string, string[]]>([
    // srcDir: "./web"
    ["/web/pages/_index.val.ts", []],
    ["/web/pages/blog/_[slug].val.ts", ["blog", "[slug]"]],
    // srcDir: "." - the project root
    ["/pages/about/_index.val.ts", ["about"]],
    // srcDir: "./app/src", and one that reads like another framework's folder
    ["/app/src/pages/_about.val.ts", ["about"]],
    ["/app/pages/docs/_[...path].val.ts", ["docs", "[[...path]]"]],
    // The FIRST `pages` is the folder: a later one is a segment of the route.
    ["/src/pages/pages/_[slug].val.ts", ["pages", "[slug]"]],
    ["/web/pages/pages/_index.val.ts", ["pages"]],
  ])("with a custom srcDir, %s -> %p", (moduleFilePath, expected) => {
    expect(parseAstroRoutePattern(moduleFilePath)).toEqual(expected);
  });

  test.each<[string, string | null]>([
    ["/src/pages/_index.val.ts", "/src/pages"],
    ["/web/pages/blog/_[slug].val.ts", "/web/pages"],
    ["/pages/_index.val.ts", "/pages"],
    ["/app/src/pages/_about.val.ts", "/app/src/pages"],
    ["/src/pages/pages/_[slug].val.ts", "/src/pages"],
    ["/content/authors.val.ts", null],
    // A module, or a folder, whose name only contains the word.
    ["/src/pages.val.ts", null],
    ["/src/webpages/_index.val.ts", null],
    ["/src/pages/readme.md", null],
    ["", null],
  ])("getAstroPagesFolder(%p) is %p", (moduleFilePath, expected) => {
    expect(getAstroPagesFolder(moduleFilePath)).toBe(expected);
  });

  test("an underscore folder in the source directory itself is not in the way", () => {
    // Astro's rule is about what is inside the pages folder.
    expect(parseAstroRoutePattern("/_site/pages/_about.val.ts")).toEqual([
      "about",
    ]);
  });

  test("a path that is not under a pages folder has no pattern", () => {
    expect(parseAstroRoutePattern("/content/authors.val.ts")).toEqual([]);
    expect(parseAstroRoutePattern("/src/pages.val.ts")).toEqual([]);
    // NOTE: this is the same answer as the root route. A module that is not a
    // route never reaches the router (the schema decides that), so the
    // ambiguity is not observable — see getSourcePathFromRoute, which only
    // looks at modules whose schema declares a router.
    expect(parseAstroRoutePattern("")).toEqual([]);
  });

  /*
   * Astro leaves an underscore FOLDER, and everything below it, out of
   * routing. A module in one has no page beside it, so it must not be read as
   * serving `/components/card` — which is what stripping the underscore from
   * every segment would have made it.
   */
  test("a module under an underscore folder is not a route module", () => {
    expect(
      parseAstroRoutePattern("/src/pages/_components/card.val.ts"),
    ).toEqual([]);
    expect(
      parseAstroRoutePattern("/src/pages/blog/_parts/_[slug].val.ts"),
    ).toEqual([]);
    expect(
      astroRouter.validate(
        "/src/pages/_components/card.val.ts" as ModuleFilePath,
        ["/components/card"],
      ),
    ).toHaveLength(1);
  });
});

describe("astroRouter.validate", () => {
  test("accepts keys that match the pattern", () => {
    expect(
      astroRouter.validate("/src/pages/blog/_[slug].val.ts" as ModuleFilePath, [
        "/blog/hello-world",
        "/blog/another",
      ]),
    ).toEqual([]);
  });

  test("rejects a key with the wrong literal segment", () => {
    const errors = astroRouter.validate(
      "/src/pages/blog/_[slug].val.ts" as ModuleFilePath,
      ["/articles/hello-world"],
    );
    expect(errors).toHaveLength(1);
    expect(errors[0].error.expectedPath).toBe("/blog/[slug]");
  });

  test("rejects a key with too many segments", () => {
    const errors = astroRouter.validate(
      "/src/pages/blog/_[slug].val.ts" as ModuleFilePath,
      ["/blog/a/b"],
    );
    expect(errors).toHaveLength(1);
  });

  test("a rest parameter matches any number of trailing segments", () => {
    expect(
      astroRouter.validate(
        "/src/pages/docs/_[...path].val.ts" as ModuleFilePath,
        ["/docs/a", "/docs/a/b/c"],
      ),
    ).toEqual([]);
  });

  /*
   * Astro's rest parameter matches nothing at all too: `docs/[...path].astro`
   * serves `/docs`, with `path` undefined. So `/docs` is a page of this route,
   * and a required catch-all would refuse the key of a page the site serves.
   */
  test("a rest parameter also matches the directory itself", () => {
    expect(
      astroRouter.validate(
        "/src/pages/docs/_[...path].val.ts" as ModuleFilePath,
        ["/docs"],
      ),
    ).toEqual([]);
  });

  test("the root route only matches /", () => {
    expect(
      astroRouter.validate("/src/pages/_index.val.ts" as ModuleFilePath, ["/"]),
    ).toEqual([]);
    expect(
      astroRouter.validate("/src/pages/_index.val.ts" as ModuleFilePath, [
        "/about",
      ]),
    ).toHaveLength(1);
  });

  test("the router id is what the schema serializes", () => {
    const schema = s
      .record(s.object({ title: s.string() }))
      .router(astroRouter);
    expect(schema["executeSerialize"]().router).toBe("astro-router");
  });
});

describe("getSourcePathFromRoute with an astro router", () => {
  const schemas = {
    ["/src/pages/blog/_[slug].val.ts" as ModuleFilePath]: s
      .record(s.object({ title: s.string() }))
      .router(astroRouter)
      ["executeSerialize"](),
    ["/content/authors.val.ts" as ModuleFilePath]: s
      .record(s.object({ name: s.string() }))
      ["executeSerialize"](),
  };

  test("resolves a pathname to the module that serves it", () => {
    expect(getSourcePathFromRoute("/blog/hello", schemas)).toEqual({
      moduleFilePath: "/src/pages/blog/_[slug].val.ts",
      sourcePath: '/src/pages/blog/_[slug].val.ts?p="/blog/hello"',
      route: "/blog/hello",
    });
  });

  test("returns null when nothing serves the pathname", () => {
    expect(getSourcePathFromRoute("/nope/at/all", schemas)).toBeNull();
  });
});

describe("a serialized astro router", () => {
  /*
   * The serialized form carries the id and not the router, so what comes back
   * has to find the pattern again by id. An id the registry does not know
   * deserializes to a router with no pattern at all, and the route's
   * parameters are then silently not looked up.
   */
  test("deserializes to a router that still checks the route's parameters", () => {
    const moduleFilePath = "/src/pages/blog/_[slug].val.ts" as SourcePath;
    const schema = s.router(
      astroRouter,
      { slug: s.string().maxLength(3) },
      s.object({ title: s.string() }),
    );
    const source = { "/blog/too-long": { title: "Hello" } };
    const before = schema["executeValidate"](moduleFilePath, source);
    const after = deserializeSchema(schema["executeSerialize"]())[
      "executeValidate"
    ](moduleFilePath, source);
    // The parameter is found by NAME in the pattern, so an error about `slug`
    // is only there if the pattern was.
    expect(JSON.stringify(after)).toContain("too-long");
    expect(after).toEqual(before);
  });
});

describe("validateUrlAgainstPattern is shared with the Next router", () => {
  test("the astro parser produces patterns it understands", () => {
    expect(
      validateUrlAgainstPattern(
        "/blog/hello",
        parseAstroRoutePattern("/src/pages/blog/_[slug].val.ts"),
      ).isValid,
    ).toBe(true);
  });
});
