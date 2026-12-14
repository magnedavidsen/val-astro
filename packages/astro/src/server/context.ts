/**
 * The part of an Astro request that Val reads and writes.
 *
 * Structural on purpose: both the `Astro` global of a page and the
 * `APIContext` of an endpoint or a middleware satisfy it, so every function in
 * this package takes "whatever Astro handed you" - and this package does not
 * have to import Astro's types, which differ between the majors it supports.
 *
 * Astro has no ambient request (no `headers()` / `getCookie()` that finds the
 * request on its own, as Next and TanStack Start have), which is why the
 * readers of this binding take the context as their first argument where the
 * other bindings take none.
 */
export type ValAstroContext = {
  request: Request;
  cookies: {
    get(name: string): { value: string } | undefined;
    set(
      name: string,
      value: string,
      options?: {
        httpOnly?: boolean;
        secure?: boolean;
        sameSite?: "lax" | "strict" | "none";
        path?: string;
        expires?: Date;
      },
    ): void;
    delete(name: string, options?: { path?: string }): void;
  };
  /** The route's parameters: what `fetchValRoute` builds the page's URL from. */
  params?: Record<string, string | undefined>;
};
