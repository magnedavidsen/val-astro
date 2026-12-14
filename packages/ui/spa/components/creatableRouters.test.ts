import { ModuleFilePath, SerializedSchema } from "@valbuild/core";
import {
  collectCreatableRouters,
  keepCreatableRouters,
  pageRouterSrcFolderOf,
} from "./creatableRouters";

const router = (
  routerId: string,
  keyDescription?: string,
): SerializedSchema => ({
  type: "record",
  item: { type: "object", items: {}, opt: false },
  opt: false,
  router: routerId,
  ...(keyDescription
    ? {
        key: {
          type: "string",
          opt: false,
          raw: false,
          description: keyDescription,
        },
      }
    : {}),
});

const content: SerializedSchema = { type: "object", items: {}, opt: false };

describe("pageRouterSrcFolderOf", () => {
  const folderOf = (schemas: Record<string, SerializedSchema>) =>
    pageRouterSrcFolderOf(schemas as Record<ModuleFilePath, SerializedSchema>);

  test("finds the default folder of each framework", () => {
    expect(
      folderOf({ "/app/blogs/[blog]/page.val.ts": router("next-app-router") }),
    ).toStrictEqual({ status: "success", data: "/app" });
    expect(
      folderOf({ "/src/pages/_index.val.ts": router("astro-router") }),
    ).toStrictEqual({ status: "success", data: "/src/pages" });
    expect(folderOf({ "/content/site.val.ts": content })).toStrictEqual({
      status: "success",
      data: null,
    });
  });

  test("an Astro site's own srcDir is read from its page modules", () => {
    expect(
      folderOf({
        "/web/pages/_index.val.ts": router("astro-router"),
        "/web/pages/blog/_[slug].val.ts": router("astro-router"),
        "/web/content/site.val.ts": content,
      }),
    ).toStrictEqual({ status: "success", data: "/web/pages" });
  });

  test("a source directory named like another framework's folder is still Astro's", () => {
    // srcDir: "./app". The content module's prefix reads as Next's `/app`;
    // the page modules know better, and are the ones asked.
    expect(
      folderOf({
        "/app/content/site.val.ts": content,
        "/app/pages/_index.val.ts": router("astro-router"),
      }),
    ).toStrictEqual({ status: "success", data: "/app/pages" });
  });

  test("two different folders is an error", () => {
    expect(
      folderOf({
        "/web/pages/_index.val.ts": router("astro-router"),
        "/src/pages/_about.val.ts": router("astro-router"),
      }).status,
    ).toBe("error");
  });
});

describe("collectCreatableRouters", () => {
  test("separates page routers from the external one", () => {
    // The external router's keys are absolute URLs, not route patterns, so it
    // needs a different form - the split is what tells the dropdown which.
    const { pageRouters, externalRouter } = collectCreatableRouters(
      {
        ["/app/blogs/[blog]/page.val.ts" as ModuleFilePath]:
          router("next-app-router"),
        ["/app/docs/[...slug]/page.val.ts" as ModuleFilePath]:
          router("next-app-router"),
        ["/content/external.val.ts" as ModuleFilePath]: router(
          "external-url-router",
        ),
        // Not a router: an ordinary record must not become a create target.
        ["/content/authors.val.ts" as ModuleFilePath]: {
          type: "record",
          item: { type: "string", opt: false, raw: false },
          opt: false,
        },
      },
      {},
    );

    expect(pageRouters.map((r) => r.patternString)).toStrictEqual([
      "/blogs/[blog]",
      "/docs/[...slug]",
    ]);
    expect(externalRouter?.moduleFilePath).toBe("/content/external.val.ts");
  });

  test("reads an Astro page's pattern from its underscore-named module", () => {
    // The key inputs of "Add page" are built from this. Read with the Next
    // conventions, `_[slug].val.ts` would ask for a literal `_[slug].val.ts`.
    const { pageRouters } = collectCreatableRouters(
      {
        ["/src/pages/_index.val.ts" as ModuleFilePath]: router("astro-router"),
        ["/src/pages/blog/_[slug].val.ts" as ModuleFilePath]:
          router("astro-router"),
        ["/src/pages/docs/_[...path].val.ts" as ModuleFilePath]:
          router("astro-router"),
      },
      {},
    );
    expect(pageRouters.map((r) => r.patternString)).toStrictEqual([
      "/",
      "/blog/[slug]",
      "/docs/[...path]",
    ]);
    expect(pageRouters[2].routePattern).toStrictEqual([
      { type: "literal", name: "docs" },
      { type: "array-param", paramName: "path", optional: true },
    ]);
  });

  test("reads an Astro page's pattern under a custom srcDir", () => {
    const { pageRouters } = collectCreatableRouters(
      {
        ["/web/pages/_index.val.ts" as ModuleFilePath]: router("astro-router"),
        ["/app/pages/blog/_[slug].val.ts" as ModuleFilePath]:
          router("astro-router"),
      },
      {},
    );
    expect(pageRouters.map((r) => r.patternString)).toStrictEqual([
      "/",
      "/blog/[slug]",
    ]);
  });

  test("carries existing keys and the key description through", () => {
    // Existing keys let the form refuse a duplicate; the description is the
    // schema author's own explanation of what a key should look like.
    const { pageRouters } = collectCreatableRouters(
      {
        ["/app/blogs/[blog]/page.val.ts" as ModuleFilePath]: router(
          "next-app-router",
          "URL slug, lowercase",
        ),
      },
      {
        ["/app/blogs/[blog]/page.val.ts" as ModuleFilePath]: {
          "/blogs/hello": {},
          "/blogs/world": {},
        },
      },
    );

    expect(pageRouters).toHaveLength(1);
    expect(pageRouters[0].existingKeys).toStrictEqual([
      "/blogs/hello",
      "/blogs/world",
    ]);
    expect(pageRouters[0].keyDescription).toBe("URL slug, lowercase");
  });

  test("a project with no routers offers nothing to create", () => {
    const { pageRouters, externalRouter } = collectCreatableRouters({}, {});
    expect(pageRouters).toStrictEqual([]);
    expect(externalRouter).toBeNull();
  });
});

/**
 * The routers a reader is handed are the same object while they say the
 * same, and never an answer made from schemas that have since changed.
 */
describe("keepCreatableRouters", () => {
  const BLOGS = "/app/blogs/[blog]/page.val.ts" as ModuleFilePath;
  const paths = [BLOGS];

  test("hands back the routers before while a router's source says the same", () => {
    const schemas = { [BLOGS]: router("next-app-router") };
    const first = keepCreatableRouters(null, schemas, paths, [
      { "/blogs/a": { title: "A" } },
    ]);
    // A page typed in: its router's source is a new object with the same keys.
    const second = keepCreatableRouters(first, schemas, paths, [
      { "/blogs/a": { title: "A, edited" } },
    ]);
    expect(second.routers).toBe(first.routers);
    // A page added: the keys moved, and so do the routers.
    const third = keepCreatableRouters(second, schemas, paths, [
      { "/blogs/a": { title: "A, edited" }, "/blogs/b": { title: "B" } },
    ]);
    expect(third.routers).not.toBe(first.routers);
    expect(third.routers.pageRouters[0]?.existingKeys).toEqual([
      "/blogs/a",
      "/blogs/b",
    ]);
  });

  test("collects again when the schemas changed and no source did", () => {
    // Code that describes the key: every source is the object it was.
    const source = { "/blogs/a": { title: "A" } };
    const before = keepCreatableRouters(
      null,
      { [BLOGS]: router("next-app-router") },
      paths,
      [source],
    );
    expect(before.routers.pageRouters[0]?.keyDescription).toBeUndefined();
    const after = keepCreatableRouters(
      before,
      { [BLOGS]: router("next-app-router", "The URL of this post.") },
      paths,
      [source],
    );
    expect(after.routers.pageRouters[0]?.keyDescription).toBe(
      "The URL of this post.",
    );
  });
});
