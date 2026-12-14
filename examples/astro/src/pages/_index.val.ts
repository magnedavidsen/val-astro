import { astroRouter, c, s } from "../../val.config";

export const schema = s.object({
  title: s.string(),
  intro: s.richtext({ bold: true, italic: true, h2: true, ul: true, a: true }),
  postsTitle: s.string(),
});

export default c.define(
  "/src/pages/_index.val.ts",
  s.router(astroRouter, schema),
  {
    "/": {
      title: "Hello from Astro (edited)",
      intro: [
        {
          tag: "p",
          children: [
            "This page is an ",
            { tag: "span", styles: ["bold"], children: ["Astro"] },
            " page. Its text lives in ",
            { tag: "span", styles: ["italic"], children: ["_index.val.ts"] },
            " beside it, and is edited in the Studio at /val.",
          ],
        },
      ],
      postsTitle: "Posts",
    },
  },
);
