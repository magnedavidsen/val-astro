import { Internal } from "@valbuild/core";
import type { ValAstroContext } from "./context";

/**
 * The cookie that says "this browser sees draft content".
 *
 * Astro has no draft mode of its own - Next has one, and its cookie is signed
 * by Next - so this binding keeps the switch itself, in the cookie the TanStack
 * binding uses, under the same name: a project moved between the two keeps
 * its editors signed in to their drafts.
 *
 * The cookie is a SWITCH, not a credential. Who may read a draft is decided by
 * the Val session (`val_session`), which the Val server signs and verifies on
 * every draft read; a visitor who sets this cookie by hand gets the published
 * content, read a little more slowly.
 */
export const VAL_DRAFT_MODE_COOKIE = "val_draft_mode";

const ENABLED = "1";

export type ValDraftMode = {
  isEnabled(): Promise<boolean>;
  enable(options?: { expires?: Date }): Promise<void>;
  disable(): Promise<void>;
};

/**
 * Draft mode for one request: read from, and written to, that request's
 * cookies. Astro adds what is set on `context.cookies` to the response of the
 * page or endpoint the context belongs to.
 */
export function valDraftMode(context: ValAstroContext): ValDraftMode {
  return {
    async isEnabled() {
      return isDraftModeEnabled(context);
    },
    async enable(options) {
      context.cookies.set(VAL_DRAFT_MODE_COOKIE, ENABLED, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        // Not `secure` unconditionally: the Studio is used over http on
        // localhost, and a Secure cookie is silently dropped there - which
        // looks exactly like draft mode refusing to turn on.
        secure: isSecureRequest(context.request),
        ...(options?.expires !== undefined ? { expires: options.expires } : {}),
      });
    },
    async disable() {
      context.cookies.delete(VAL_DRAFT_MODE_COOKIE, { path: "/" });
    },
  };
}

/** Whether this request asks for draft content. */
export function isDraftModeEnabled(context: ValAstroContext): boolean {
  try {
    return context.cookies.get(VAL_DRAFT_MODE_COOKIE)?.value === ENABLED;
  } catch {
    // A prerendered page has no request cookies, and Astro throws when they
    // are read there: such a page is the published content by definition.
    return false;
  }
}

/**
 * Whether Val is turned on in this browser (the `val_enable` cookie, set by
 * `/api/val/enable`): what decides if a page loads Val's client at all.
 */
export function hasValEnableCookie(context: ValAstroContext): boolean {
  try {
    return (
      context.cookies.get(Internal.VAL_ENABLE_COOKIE_NAME)?.value === "true"
    );
  } catch {
    return false;
  }
}

function isSecureRequest(request: Request): boolean {
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}
