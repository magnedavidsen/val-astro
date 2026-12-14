import { defineConfig } from "astro/config";
import node from "@astrojs/node";

export default defineConfig({
  // Val's API and Studio are answered per request, and so is a page an editor
  // is looking at a draft of. A page that never shows a draft to anyone can
  // still be prerendered (`export const prerender = true`).
  output: "server",
  adapter: node({ mode: "standalone" }),
  server: { port: 3459 },
});
