import { astroRouter, c, s } from "../../../val.config";

export const schema = s.object({
  title: s.string(),
  summary: s.string(),
  body: s.richtext({ bold: true, italic: true, h2: true, ul: true, a: true }),
});

export default c.define(
  "/src/pages/blog/_[slug].val.ts",
  s.router(astroRouter, schema),
  {
    "/blog/first-post": {
      title: "The first post",
      summary: "Where a page's content comes from.",
      body: [
        {
          tag: "p",
          children: [
            "Each post is an entry in this module, under the URL it is served at.",
          ],
        },
      ],
    },
    "/blog/second-post": {
      title: "The second post",
      summary: "Adding a page is adding an entry.",
      body: [
        {
          tag: "p",
          children: ["Add one in the Studio, and the page exists."],
        },
      ],
    },
  },
);
