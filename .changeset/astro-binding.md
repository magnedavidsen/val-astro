---
"@valbuild/astro": minor
"@valbuild/core": minor
"@valbuild/shared": minor
"@valbuild/server": minor
"@valbuild/ui": minor
"@valbuild/cli": minor
---

**Val works with Astro.** The new `@valbuild/astro` package is a binding for Astro sites rendered on the server: the Val API and the Studio as an Astro endpoint and page, `fetchVal`, `fetchValKey` and `fetchValRoute` for reading content in a page's frontmatter, draft mode, and the Studio's Preview - "On this page", Select & edit and a preview that follows what you type - without React in the browser. Pages are router modules as on the other frameworks: `s.router(astroRouter, schema)` in a file named after its page with an underscore in front (`src/pages/blog/_[slug].val.ts` beside `src/pages/blog/[slug].astro`), so the Studio lists them as pages and can add and remove them. A site with its own `srcDir` keeps them under `<srcDir>/pages` and needs no setting for it.
