# @valbuild/astro

Val for [Astro](https://astro.build).

Content lives in `.val.ts` files in your repository — type-checked, refactorable,
reviewable in a pull request — and non-developers edit it in Val Studio, which
this package mounts at `/val`.

Pages stay Astro pages: content is read in the frontmatter and printed as HTML.
No React reaches a visitor's browser, and a visitor's page carries nothing of
Val's but a few hundred bytes of script that finds nothing to do.

## Table of contents

- [Installation](#installation)
- [Wiring it up](#wiring-it-up)
- [Reading content](#reading-content)
- [Pages](#pages)
- [Preview and draft mode](#preview-and-draft-mode)
- [Rich text](#rich-text)
- [Differences from `@valbuild/next` and `@valbuild/tanstack`](#differences-from-valbuildnext-and-valbuildtanstack)

## Installation

```sh
npm install @valbuild/astro @valbuild/core react react-dom
```

`react` and `react-dom` are used on the server only (rich text is rendered
with Val's React component, to HTML). You do not need `@astrojs/react`.

Val needs a server: the API, the Studio and a page an editor sees a draft of are
answered per request. Use `output: "server"` with an adapter, or keep the
default and set `export const prerender = false` on those pages.

## Wiring it up

Five files. `examples/astro` in the Val repository has all of them.

**`val.config.ts`**

```ts
import { initVal } from "@valbuild/astro";

const { s, c, val, config, astroRouter } = initVal({
  project: "myteam/myproject",
});

export { s, c, val, config, astroRouter };
```

**`val.modules.ts`** — every content file, listed:

```ts
import { modules } from "@valbuild/astro";
import { config } from "./val.config";

export default modules(config, [
  { def: () => import("./src/pages/_index.val") },
  { def: () => import("./src/content/site.val") },
]);
```

**`src/val/val.server.ts`**

```ts
import { initValServer, initValContent } from "@valbuild/astro/server";
import { config } from "../../val.config";
import valModules from "../../val.modules";

export const { valApiHandler } = initValServer(valModules, config);
export const {
  fetchVal,
  fetchValKey,
  fetchValRoute,
  fetchValRouteUrl,
  fetchValDraft,
} = initValContent(config, valModules);
```

**`src/pages/api/val/[...path].ts`** — the API:

```ts
import type { APIRoute } from "astro";
import { valApiHandler } from "../../../val/val.server";

export const prerender = false;
export const ALL: APIRoute = (context) => valApiHandler(context);
```

**`src/pages/val/[...path].astro`** — the Studio:

```astro
---
import { valStudio } from "@valbuild/astro/server";
import { config } from "../../../val.config";
export const prerender = false;
---

<html>
  <head><title>Val Studio</title></head>
  <body>
    <Fragment set:html={valStudio(config)} />
    <script>
      import { registerValModules } from "@valbuild/astro/client";
      import valModules from "../../../val.modules";
      registerValModules(valModules);
    </script>
  </body>
</html>
```

And in the layout your pages share, two additions — what makes a page
editable from the Studio:

```astro
---
import { valHead } from "@valbuild/astro/server";
import { config } from "../../val.config";
import { fetchValDraft } from "../val/val.server";
const val = valHead(Astro, { config, draft: await fetchValDraft(Astro) });
---

<html>
  <head>
    <Fragment set:html={val} />
  </head>
  <body>
    <slot />
    <script>
      import { startVal } from "@valbuild/astro/client";
      startVal();
    </script>
  </body>
</html>
```

`valHead` is the empty string for a visitor, and `startVal()` then does
nothing. For an editor it carries what the Studio needs to know about the
render, and `startVal()` loads Val's editing tools.

## Reading content

Astro keeps the request in `Astro` (in an endpoint or middleware: `context`)
and nowhere else, so every reader takes it first. That is how a reader knows
whether this visitor is an editor looking at a draft.

```astro
---
import { fetchVal } from "../val/val.server";
import siteVal from "../content/site.val";
const site = await fetchVal(Astro, siteVal);
---

<footer>{site.footer}</footer>
```

A value used somewhere that is not text on the page — an `id`, a class, the
`<title>`, a URL you build — goes through `val.raw()`, which takes Val's
invisible edit marks off it. Or say so once, in the schema: `s.string().raw()`.

An element whose content is not text (an image, a whole section) is marked
with `val.attrs()`: `<img src={hero.url} {...val.attrs(hero)} />`.

## Pages

A page's content is a router module: a record of the page's content by URL,
in a file named after the page **with an underscore in front**, so that Astro
does not try to serve it.

| Page                             | Module                             |
| -------------------------------- | ---------------------------------- |
| `src/pages/index.astro`          | `src/pages/_index.val.ts`          |
| `src/pages/about.astro`          | `src/pages/_about.val.ts`          |
| `src/pages/blog/[slug].astro`    | `src/pages/blog/_[slug].val.ts`    |
| `src/pages/docs/[...path].astro` | `src/pages/docs/_[...path].val.ts` |

A site that sets [`srcDir`](https://docs.astro.build/en/reference/configuration-reference/#srcdir)
needs no setting in Val: the modules go beside the pages there too
(`web/pages/blog/_[slug].val.ts` for `srcDir: "./web"`), and Val takes the
folder named `pages` nearest the project root in a page module's path to be
the pages directory. So the one thing a source directory cannot have is a
folder called `pages` in its own path (`srcDir: "./pages"`).

```ts
// src/pages/blog/_[slug].val.ts
import { astroRouter, c, s } from "../../../val.config";

export default c.define(
  "/src/pages/blog/_[slug].val.ts",
  s.router(astroRouter, s.object({ title: s.string() })),
  {
    "/blog/first-post": { title: "The first post" },
  },
);
```

```astro
---
// src/pages/blog/[slug].astro
import { fetchValRoute } from "../../val/val.server";
import postVal from "./_[slug].val";

const post = await fetchValRoute(Astro, postVal);
if (post === null) {
  return new Response("Not found", { status: 404 });
}
---

<h1>{post.title}</h1>
```

`fetchValRoute` builds the URL from the module's file name and `Astro.params`
and returns that entry, or `null`. The Studio lists router modules as pages,
opens them in its Preview, and lets editors add and remove entries — which is
adding and removing pages.

## Preview and draft mode

The Studio shows your site in a frame, with draft mode on: readers return the
editor's unsaved content, and every string carries the path of the content it
came from. In the browser, `startVal()` turns those into `data-val-path`
attributes, which is what "On this page" and Select & edit work from.

An Astro page is HTML made on the server, so there is no content in the
browser to patch while an editor types. The page is fetched again instead,
when the Studio says the draft it was rendered from has moved.

Draft mode is a cookie (`val_draft_mode`) that this package keeps itself,
since Astro has no draft mode. It is a switch, not a credential: a draft is
only ever read for a request with a valid Val session.

A page that can show a draft must not be cached for everyone. If your pages
set `Cache-Control`, leave it off when `isDraftModeEnabled(Astro)` (from
`@valbuild/astro/server`) is true.

## Rich text

```astro
---
import { renderValRichText } from "@valbuild/astro/server";
---

<article set:html={renderValRichText(page.body, { theme: { h2: "title" } })} />
```

The same elements and `theme` as `<ValRichText>` in the React bindings,
rendered to HTML on the server.

## Differences from `@valbuild/next` and `@valbuild/tanstack`

- Readers take the Astro context as their first argument.
- There are no hooks (`useVal`): content is read on the server. An island
  gets its content as props from the page that renders it.
- The preview follows edits by fetching the page again, not by patching it,
  so it is a moment behind where a React page is instant.
- Not here yet: `ValImage` / `ValVideo`, the component editor, analytics,
  the MCP server, proposals previewed on the site, and an Astro integration
  that adds the two routes for you.
