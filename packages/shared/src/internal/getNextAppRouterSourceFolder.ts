import { ModuleFilePath, getAstroPagesFolder } from "@valbuild/core";

export function getNextAppRouterSourceFolder(moduleFilePath: ModuleFilePath) {
  if (moduleFilePath.startsWith("/app")) {
    return "/app";
  } else if (moduleFilePath.startsWith("/src/app")) {
    return "/src/app";
  }
  return null;
}

/**
 * The folder a TanStack Router app keeps its route files in.
 *
 * The same question as above for the other convention: `routes/` at the project
 * root, or under `src/`. A Val module for a route lives beside the route file
 * and is named the same way, so this is the prefix to strip before reading the
 * route pattern out of the rest.
 */
export function getTanStackRouterSourceFolder(moduleFilePath: ModuleFilePath) {
  if (moduleFilePath.startsWith("/routes/")) {
    return "/routes";
  } else if (moduleFilePath.startsWith("/src/routes/")) {
    return "/src/routes";
  }
  return null;
}

/** The id `astroRouter` serializes to. */
const ASTRO_ROUTER_ID = "astro-router";

/**
 * The folder an Astro site keeps its pages in: `src/pages`, or the `pages`
 * folder of the site's own `srcDir`.
 *
 * For a module that IS an Astro route module (its schema is
 * `.router(astroRouter)`, or it was handed to `fetchValRoute`). The source
 * directory is read off the path - see `getAstroPagesFolder` in core, which
 * is the one reading of it - so asking this about any other module would
 * claim every folder named `pages`, a Next Pages Router's included.
 */
export function getAstroRouterSourceFolder(moduleFilePath: ModuleFilePath) {
  return getAstroPagesFolder(moduleFilePath);
}

/**
 * The route folder of whichever page router this module belongs to.
 *
 * With the module's router id, the answer is that router's own: an Astro site
 * with `srcDir: "./app"` keeps its pages in `/app/pages`, which the prefix
 * alone would hand to Next. Without one - the Studio also asks about modules
 * that are not routers - only the default folders are recognised, whose
 * prefixes are disjoint: `app/`, `routes/` and `src/pages/`.
 */
export function getPageRouterSourceFolder(
  moduleFilePath: ModuleFilePath,
  routerId?: string,
) {
  if (routerId === ASTRO_ROUTER_ID) {
    return getAstroRouterSourceFolder(moduleFilePath);
  }
  return (
    getNextAppRouterSourceFolder(moduleFilePath) ??
    getTanStackRouterSourceFolder(moduleFilePath) ??
    (routerId === undefined && moduleFilePath.startsWith("/src/pages/")
      ? "/src/pages"
      : null)
  );
}

/**
 * Whether a route folder is a TanStack Router one.
 *
 * Exported so the pattern derivation and the source-folder detection cannot
 * drift apart about what `/src/routes` means.
 */
export function isTanStackRoutesFolder(srcFolder: string): boolean {
  return srcFolder === "/routes" || srcFolder === "/src/routes";
}

/**
 * Whether a route folder is an Astro pages folder: `/src/pages`, or
 * `/<srcDir>/pages`. Exported for the same reason as
 * `isTanStackRoutesFolder`, and asked after it - `/src/routes/pages` cannot
 * come out of the detection above, but the order makes that not matter.
 */
export function isAstroPagesFolder(srcFolder: string): boolean {
  return srcFolder === "/pages" || srcFolder.endsWith("/pages");
}
