import type { ValConfig } from "@valbuild/core";
import { VAL_CONFIG_SESSION_STORAGE_KEY } from "@valbuild/shared/client";
import { VAL_APP_ID, VAL_APP_PATH, VERSION as UI_VERSION } from "@valbuild/ui";
import { jsonForScript } from "./valHead";

/**
 * The Studio, as HTML for the body of the page it lives on.
 *
 * The Studio is Val's own app, served by the API; the page is only what it
 * mounts in. It navigates within itself (`/val/~/...`), hence the rest
 * parameter in the page's file name.
 *
 * @example
 * ```astro
 * ---
 * // src/pages/val/[...path].astro
 * import { valStudio } from "@valbuild/astro/server";
 * import { config } from "../../../val.config";
 * export const prerender = false;
 * ---
 * <html>
 *   <head><title>Val Studio</title></head>
 *   <body>
 *     <Fragment set:html={valStudio(config)} />
 *     <script>
 *       import { registerValModules } from "@valbuild/astro/client";
 *       import valModules from "../../../val.modules";
 *       registerValModules(valModules);
 *     </script>
 *   </body>
 * </html>
 * ```
 */
export function valStudio(config: ValConfig): string {
  const app = `/api/val/static${UI_VERSION ? `/${UI_VERSION}` : ""}${VAL_APP_PATH}`;
  return [
    `<div id="${VAL_APP_ID}"></div>`,
    // Where the Studio reads the project's config from. Inline, so it is
    // there before the app's script runs.
    `<script>sessionStorage.setItem(${jsonForScript(VAL_CONFIG_SESSION_STORAGE_KEY)}, JSON.stringify(${jsonForScript(config)}));</script>`,
    `<script type="module" crossorigin="anonymous" src="${app}"></script>`,
  ].join("");
}
