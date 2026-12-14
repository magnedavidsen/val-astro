import { s, c } from "./val.config";
import { getCollection } from "astro:content";
import { defineConfig } from "astro/config";
import type { APIRoute } from "astro";
import * as astro from "astro";

/**
 * A Val module beside an Astro page can end up importing from Astro: a helper
 * shared with the page, or a type. None of these resolve outside Astro's own
 * Vite pipeline, so the loader has to let the IMPORT through and refuse only
 * the use.
 */
export const usesAstro = {
  collection: () => getCollection("blog"),
  config: () => defineConfig({}),
  namespace: astro,
};
export type Handler = APIRoute;

export default c.define("/page.val.ts", s.object({ title: s.string() }), {
  title: "Hello",
});
