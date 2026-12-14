import { AsyncLocalStorage } from "node:async_hooks";
import { Internal, ValConfig, ValModules } from "@valbuild/core";
import type {
  CommitContext,
  CommitResult,
  ValPatchStore,
} from "@valbuild/server";
import {
  serverCanStartLazily,
  type ValApiOptions,
} from "@valbuild/server/internal";
import { keptOnce } from "@valbuild/shared/internal";
import { VERSION } from "../version";
import type { ValAstroContext } from "./context";
import { serializeCookie } from "./serializeCookie";
import { valDraftMode } from "./valDraftMode";

/**
 * What `http` mode needs: the project's key and secret, and where its content
 * is. In this mode Val's content service holds the editors' changes, and
 * editors sign in at val.build.
 */
export type ValHttpMode = {
  apiKey: string;
  valSecret: string;
  gitCommit?: string;
  gitBranch?: string;
  valContentUrl?: string;
};

/** The options `initValServer` and `initValContent` share. */
export type ValServerOptions = {
  /**
   * The project's files (`val.config.ts`, `val.modules.ts`, the `.val.ts`
   * files) by path, for a server that has no file system to read them from.
   */
  sourceFiles?: Record<string, string>;
  /** Where unsaved changes are kept, when not in the default place. */
  patchStore?: ValPatchStore;
  /**
   * Answer without a Val session. Only correct when the host authorises every
   * request before it reaches this server (a password in front of a preview
   * copy, a private network).
   */
  unsafelyAllowUnauthenticated?: boolean;
  http?: ValHttpMode;
};

/**
 * The request the Val server is answering right now.
 *
 * The Val server is created once and told how to turn draft mode on and off
 * with callbacks that take no request - Next and TanStack Start find it
 * themselves. Astro hands the request to the endpoint and nowhere else, so
 * the endpoint puts it here for the length of one call.
 */
const requests = new AsyncLocalStorage<ValAstroContext>();

function currentRequest(): ValAstroContext {
  const context = requests.getStore();
  if (context === undefined) {
    throw new Error(
      "Val: draft mode was changed outside of a request to the Val API. Call valApiHandler from the endpoint at src/pages/api/val/[...path].ts, and pass it the endpoint's context.",
    );
  }
  return context;
}

/**
 * Create the handler for Val's API.
 *
 * @example
 * ```ts
 * // src/pages/api/val/[...path].ts
 * import type { APIRoute } from "astro";
 * import { valApiHandler } from "../../../val/val.server";
 *
 * export const prerender = false;
 * export const ALL: APIRoute = (context) => valApiHandler(context);
 * ```
 */
export function initValServer(
  valModules: ValModules,
  config: ValConfig,
  opts?: ValServerOptions & {
    /** Format a `.val.ts` file the way the project formats its code. */
    formatter?: (code: string, filePath: string) => Promise<string> | string;
    /** Take what a save changed, where the server cannot write files itself. */
    commitPrepared?: (commit: {
      patchedSourceFiles: Record<string, string | null>;
    }) => Promise<void>;
    publishOverride?: (context: CommitContext) => Promise<CommitResult>;
  },
): {
  valApiHandler: (context: ValAstroContext) => Promise<Response>;
} {
  const route = "/api/val";
  const options = valApiOptions(config, opts);
  const loadRouter = async (): Promise<(req: Request) => Promise<Response>> => {
    // Imported here, not at the top: `@valbuild/server` is the whole server,
    // TypeScript compiler included, and a module that imports it statically
    // makes every page's first request pay for it.
    const { createValApiRouter, createValServer } =
      await import("@valbuild/server");
    return createValApiRouter(
      route,
      createValServer(
        valModules,
        route,
        options,
        config,
        {
          async isEnabled() {
            return valDraftMode(currentRequest()).isEnabled();
          },
          onEnable(_success, enableOptions) {
            return valDraftMode(currentRequest()).enable(enableOptions);
          },
          onDisable() {
            return valDraftMode(currentRequest()).disable();
          },
        },
        opts?.formatter,
        opts?.commitPrepared,
        opts?.publishOverride,
      ),
      (valRes): Response => {
        const headers = new Headers();
        const valResHeaders = ("headers" in valRes && valRes.headers) || {};
        for (const key in valResHeaders) {
          const value = valResHeaders[key];
          if (typeof value === "string") {
            headers.set(key, value);
          }
        }
        if ("cookies" in valRes && valRes.cookies) {
          for (const [cookieName, cookie] of Object.entries(valRes.cookies)) {
            headers.append("Set-Cookie", serializeCookie(cookieName, cookie));
          }
        }
        if ("json" in valRes) {
          headers.set("Content-Type", "application/json");
          return new Response(JSON.stringify(valRes.json), {
            headers,
            status: valRes.status,
          });
        }
        if (valRes.status === 302) {
          headers.set("Location", valRes.redirectTo);
          // Not `Response.redirect`: its headers are immutable, and the
          // cookies set above have to travel with the redirect.
          return new Response(null, { status: valRes.status, headers });
        }
        return new Response("body" in valRes ? valRes.body : null, {
          headers,
          status: valRes.status,
        });
      },
    );
  };
  // Kept once made, never as a promise: see `keptOnce`.
  const router = keptOnce(loadRouter);
  if (!serverCanStartLazily(options)) {
    router().catch(() => {});
  }
  return {
    valApiHandler: async (context) => {
      const handle = await router();
      return requests.run(context, () => handle(context.request));
    },
  };
}

/**
 * The options the Val server and the readers are both made with. They have to
 * be the same: the two share one runtime per `valModules`, and a second set
 * of options for it is refused with a warning.
 */
export function valApiOptions(
  config: ValConfig,
  opts: ValServerOptions | undefined,
): ValApiOptions {
  const coreVersion = Internal.VERSION.core;
  if (!coreVersion) {
    throw new Error("Could not get @valbuild/core package version");
  }
  const astroVersion = VERSION;
  if (!astroVersion) {
    throw new Error("Could not get @valbuild/astro package version");
  }
  return {
    versions: {
      // Named for the first binding: the field carries the version of
      // whichever framework package is in use, and `framework` says which.
      next: astroVersion,
      core: coreVersion,
      framework: "astro",
    },
    ...config,
    ...(opts?.sourceFiles !== undefined
      ? { sourceFiles: opts.sourceFiles }
      : {}),
    ...(opts?.patchStore !== undefined ? { patchStore: opts.patchStore } : {}),
    ...(opts?.unsafelyAllowUnauthenticated !== undefined
      ? { unsafelyAllowUnauthenticated: opts.unsafelyAllowUnauthenticated }
      : {}),
    ...(opts?.http !== undefined ? opts.http : {}),
  };
}
