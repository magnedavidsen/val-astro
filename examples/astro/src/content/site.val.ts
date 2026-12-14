import { c, s } from "../../val.config";

export const schema = s.object({
  name: s.string(),
  tagline: s.string(),
  footer: s.string(),
});

export default c.define("/src/content/site.val.ts", schema, {
  name: "Val on Astro",
  tagline: "Content in your code, edited on the page.",
  footer: "Built with Astro and Val.",
});
