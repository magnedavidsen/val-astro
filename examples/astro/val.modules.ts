import { modules } from "@valbuild/astro";
import { config } from "./val.config";

export default modules(config, [
  { def: () => import("./src/pages/_index.val") },
  { def: () => import("./src/pages/blog/_[slug].val") },
  { def: () => import("./src/content/site.val") },
]);
