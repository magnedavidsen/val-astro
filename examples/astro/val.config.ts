import { initVal } from "@valbuild/astro";

const { s, c, val, config, astroRouter, externalPageRouter } = initVal({
  project: "valbuild/val-examples-astro",
  root: "/examples/astro",
  defaultTheme: "dark",
});

export { s, c, val, config, astroRouter, externalPageRouter };
