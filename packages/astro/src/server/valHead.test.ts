import { Internal } from "@valbuild/core";
import { initVal } from "../initVal";
import type { ValPageDraft } from "../ValPageDraft";
import type { ValAstroContext } from "./context";
import { jsonForScript, valHead } from "./valHead";

function contextOf(cookies: Record<string, string>): ValAstroContext {
  return {
    request: new Request("https://example.com/"),
    cookies: {
      get: (name) =>
        cookies[name] === undefined ? undefined : { value: cookies[name] },
      set: () => {},
      delete: () => {},
    },
  };
}

const { s, c } = initVal();

function fail(message: string): never {
  throw new Error(message);
}

const NO_DRAFT: ValPageDraft = {
  draftMode: false,
  holds: [],
  holdsVersions: {},
};

/**
 * The promise of the package: a visitor's page carries nothing of Val's, so
 * `startVal()` finds nothing and loads nothing.
 */
test("a visitor gets nothing", () => {
  expect(valHead(contextOf({}), { config: {}, draft: NO_DRAFT })).toBe("");
  expect(valHead(contextOf({}), { config: {} })).toBe("");
});

test("a browser with Val turned on gets the page's state", () => {
  const html = valHead(
    contextOf({ [Internal.VAL_ENABLE_COOKIE_NAME]: "true" }),
    { config: { project: "a/b" }, draft: NO_DRAFT },
  );
  expect(html).toMatch(
    /^<script type="application\/json" id="val-page">.*<\/script>$/,
  );
  expect(html).toContain('"project":"a/b"');
  expect(html).toContain('"draftMode":false');
});

test("a draft render says what it holds", () => {
  const [path] = Internal.splitModuleFilePathAndModulePath(
    Internal.getValPath(
      c.define("/src/pages/_index.val.ts", s.string(), "Hello"),
    ) ?? fail("a module has a path"),
  );
  const html = valHead(contextOf({}), {
    config: {},
    draft: { draftMode: true, holds: [path], holdsVersions: {} },
  });
  expect(html).toContain('"draftMode":true');
  expect(html).toContain('"holds":["/src/pages/_index.val.ts"]');
});

/**
 * The config is the developer's, but nothing says a project name cannot hold
 * `</script>`, and a script element ends at the first one.
 */
test("nothing in the state can end the script element", () => {
  const json = jsonForScript({ text: "</script><script>alert(1)</script>&" });
  expect(json).not.toContain("<");
  expect(json).not.toContain(">");
  expect(JSON.parse(json)).toEqual({
    text: "</script><script>alert(1)</script>&",
  });
});
