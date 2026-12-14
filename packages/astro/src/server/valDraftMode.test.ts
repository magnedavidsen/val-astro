import type { ValAstroContext } from "./context";
import {
  hasValEnableCookie,
  isDraftModeEnabled,
  valDraftMode,
  VAL_DRAFT_MODE_COOKIE,
} from "./valDraftMode";

type SetCall = Parameters<ValAstroContext["cookies"]["set"]>;

function contextOf(
  url: string,
  cookies: Record<string, string> = {},
): ValAstroContext & { set: SetCall[]; deleted: string[] } {
  const set: SetCall[] = [];
  const deleted: string[] = [];
  return {
    request: new Request(url),
    cookies: {
      get: (name) =>
        cookies[name] === undefined ? undefined : { value: cookies[name] },
      set: (...args) => {
        set.push(args);
      },
      delete: (name) => {
        deleted.push(name);
      },
    },
    set,
    deleted,
  };
}

test("draft mode is the cookie, and nothing else", () => {
  expect(isDraftModeEnabled(contextOf("https://example.com/"))).toBe(false);
  expect(
    isDraftModeEnabled(
      contextOf("https://example.com/", { [VAL_DRAFT_MODE_COOKIE]: "1" }),
    ),
  ).toBe(true);
  expect(
    isDraftModeEnabled(
      contextOf("https://example.com/", { [VAL_DRAFT_MODE_COOKIE]: "true" }),
    ),
  ).toBe(false);
});

test("turned on for a session, draft mode runs out with it", async () => {
  const expires = new Date("2030-01-01T00:00:00Z");
  const context = contextOf("https://www.example.com/api/val/enable");
  await valDraftMode(context).enable({ expires });
  expect(context.set).toEqual([
    [
      VAL_DRAFT_MODE_COOKIE,
      "1",
      { httpOnly: true, sameSite: "lax", path: "/", secure: true, expires },
    ],
  ]);
});

/**
 * A Secure cookie is dropped by the browser over http, which is how the
 * Studio is used on localhost: draft mode would silently never turn on.
 */
test("over http the cookie is not Secure", async () => {
  const context = contextOf("http://localhost:4321/api/val/enable");
  await valDraftMode(context).enable();
  expect(context.set[0][2]).toMatchObject({ secure: false });
});

test("turned off, the cookie is deleted", async () => {
  const context = contextOf("https://example.com/", {
    [VAL_DRAFT_MODE_COOKIE]: "1",
  });
  await valDraftMode(context).disable();
  expect(context.deleted).toEqual([VAL_DRAFT_MODE_COOKIE]);
});

/** Astro throws when a prerendered page reads its request's cookies. */
test("a page with no cookies to read is the published one", () => {
  const context = contextOf("https://example.com/");
  context.cookies.get = () => {
    throw new Error("Astro.cookies is not available on prerendered pages");
  };
  expect(isDraftModeEnabled(context)).toBe(false);
  expect(hasValEnableCookie(context)).toBe(false);
});
