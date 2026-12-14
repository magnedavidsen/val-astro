import {
  initVal as createValSystem,
  type ValConfig,
  type InitVal,
  type ValConstructor,
  Internal,
  type ValRouter,
  type ExternalPageRouter,
} from "@valbuild/core";
import { attrs, raw } from "@valbuild/react/stega";
import { decodeValPathsOfString } from "./decodeValPathsOfString";
import { getUnpatchedUnencodedVal } from "./getUnpatchedUnencodedVal";

const astroRouter: ValRouter = Internal.astroRouter;
const externalPageRouter: ExternalPageRouter = Internal.externalPageRouter;

/**
 * Create Val for an Astro project.
 *
 * @example
 * ```ts
 * // val.config.ts
 * import { initVal } from "@valbuild/astro";
 *
 * const { s, c, val, config, astroRouter } = initVal({
 *   project: "myteam/myproject",
 *   defaultTheme: "dark",
 * });
 *
 * export { s, c, val, config, astroRouter };
 * ```
 */
export const initVal = (
  config?: ValConfig,
): InitVal & {
  val: ValConstructor & {
    /**
     * The attributes that mark an element as showing this content, for an
     * element whose content is not text (an image, a whole section):
     * `<section {...val.attrs(page.hero)}>`.
     */
    attrs: typeof attrs;
    /** The value without Val's invisible marks: for an `id`, a URL, a class. */
    raw: typeof raw;
    unstable_getUnpatchedUnencodedVal: typeof getUnpatchedUnencodedVal;
    unstable_decodeValPathsOfString: typeof decodeValPathsOfString;
  };
  /**
   * The router of pages in `src/pages` (or `<srcDir>/pages`): a module named after its page, with
   * an underscore so Astro does not serve it (`src/pages/blog/_[slug].val.ts`
   * beside `src/pages/blog/[slug].astro`), holds that page's content by URL.
   */
  astroRouter: ValRouter;
  externalPageRouter: ExternalPageRouter;
} => {
  const { s, c, val, config: systemConfig } = createValSystem(config);
  return {
    s,
    c,
    astroRouter,
    externalPageRouter,
    val: {
      ...val,
      attrs,
      raw,
      unstable_getUnpatchedUnencodedVal: getUnpatchedUnencodedVal,
      unstable_decodeValPathsOfString: decodeValPathsOfString,
    },
    config: { ...systemConfig, ...config },
  };
};
