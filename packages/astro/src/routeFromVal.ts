import { Internal, type ModuleFilePath, type SourcePath } from "@valbuild/core";
import {
  getAstroRouterSourceFolder,
  getPatternFromModuleFilePath,
  parseRoutePattern,
} from "@valbuild/shared/client";

/** The parameters of an Astro route: `Astro.params`. */
export type AstroRouteParams = Record<string, string | undefined>;

/**
 * The URL - the key in a router module - of the page a route module's file
 * and a request's parameters name, or `null` (with the reason logged) when
 * they do not name one.
 *
 * - /src/pages/blog/_[slug].val.ts    + { slug: "hello" }    -> /blog/hello
 * - /src/pages/docs/_[...path].val.ts + { path: "a/b" }      -> /docs/a/b
 * - /src/pages/docs/_[...path].val.ts + { path: undefined }  -> /docs
 * - /src/pages/_index.val.ts          + {}                   -> /
 * - /web/pages/blog/_[slug].val.ts    + { slug: "hello" }    -> /blog/hello
 *
 * The last is a site with `srcDir: "./web"`: the pages folder is the first
 * folder named `pages` in the module's path, whatever is before it.
 *
 * Astro hands a rest parameter over as ONE string with its slashes in it, and
 * as `undefined` for the page at the top - where Next hands over an array.
 */
export function valRouteUrl(
  path: SourcePath | ModuleFilePath,
  params: AstroRouteParams | undefined,
  methodName: string,
): string | null {
  const [filePath] = Internal.splitModuleFilePathAndModulePath(path);
  const srcFolder = getAstroRouterSourceFolder(filePath);
  if (srcFolder === null) {
    Internal.log.error(
      `${methodName} was used with a Val module that is not in the site's pages folder (${filePath}). Name the module after the page it belongs to, with an underscore so Astro does not serve it: /src/pages/blog/_[slug].val.ts beside /src/pages/blog/[slug].astro (or under <srcDir>/pages, for a site that sets srcDir).`,
    );
    return null;
  }
  const pattern = parseRoutePattern(
    getPatternFromModuleFilePath(filePath, srcFolder),
  );
  const parts: string[] = [];
  const missing: string[] = [];
  for (const part of pattern) {
    if (part.type === "literal") {
      parts.push(part.name);
      continue;
    }
    const value = params?.[part.paramName];
    if (typeof value === "string" && value !== "") {
      parts.push(value);
    } else if (!part.optional) {
      missing.push(`[${part.paramName}]`);
    }
  }
  if (missing.length > 0) {
    Internal.log.error(
      `${methodName} could not find the page: the parameters ${missing.join(", ")} of ${filePath} were not provided. Pass the page's own parameters (Astro.params), and name the module after the page it belongs to.`,
    );
    return null;
  }
  return `/${parts.join("/")}`;
}
