import {
  type JsonEntryContentOf,
  type Resolvable,
  type ResolvedVal,
  type RouteValueOf,
} from "@valbuild/react/stega";
import {
  type ReadEnv,
  awaitResolved,
  isJsonValuesRecordSchema,
  resolveVal,
  resolveValEntry,
  snapshotSource,
} from "@valbuild/react/internal";
import {
  Internal,
  type ModuleFilePath,
  type ResolvableModule,
  type SourceObject,
  type ValConfig,
  type ValModules,
} from "@valbuild/core";
import {
  keptOnce,
  readerSchemaVersion,
  type ContentSource,
} from "@valbuild/shared/internal";
import {
  createValRuntime,
  draftForRequest,
  readDraftChanges,
  type ReaderRuntime,
} from "@valbuild/server/internal";
import { type AstroRouteParams, valRouteUrl } from "../routeFromVal";
import type { ValPageDraft } from "../ValPageDraft";
import type { ValAstroContext } from "./context";
import { valApiOptions, type ValServerOptions } from "./initValServer";
import { isDraftModeEnabled } from "./valDraftMode";

const WHERE =
  "fetchVal reads content on the server: call it in the frontmatter of a page or a component, in an endpoint or in middleware.";

/**
 * What a read needs of the request, in the shape Val's request-free reading
 * code asks for it.
 */
function requestOf(context: ValAstroContext) {
  return {
    isEnabled: async () => isDraftModeEnabled(context),
    getHeaders: async () => ({
      get: (name: string) => context.request.headers.get(name),
    }),
    getCookies: async () => ({
      get(name: string) {
        try {
          const value = context.cookies.get(name)?.value;
          return value === undefined ? undefined : { name, value };
        } catch {
          // A prerendered page: no cookies, so no session and no draft.
          return undefined;
        }
      },
    }),
  };
}

function readEnv(enabled: boolean, draft: ContentSource | null): ReadEnv {
  // The built content is the modules themselves: `snapshotSource(undefined)`
  // passes every read on to them.
  const built = snapshotSource(undefined);
  return {
    sources: draft === null ? [built] : [draft, built],
    // What makes the page editable: with draft mode on, every string carries
    // the path of the content it came from (invisibly), and the bridge in the
    // page turns those into `data-val-path` attributes.
    encode: enabled,
    schemaVersionOf: readerSchemaVersion,
  };
}

/**
 * Create the functions pages read their content with.
 *
 * Every one takes Astro's context first - the `Astro` global in a page or a
 * component, the `context` of an endpoint or middleware - because that is the
 * only place Astro keeps the request, and the request is what says whether
 * this visitor is an editor looking at a draft.
 *
 * @example
 * ```ts
 * // src/val/val.server.ts
 * import { initValServer, initValContent } from "@valbuild/astro/server";
 * import { config } from "../../val.config";
 * import valModules from "../../val.modules";
 *
 * export const { valApiHandler } = initValServer(valModules, config);
 * export const { fetchVal, fetchValRoute, fetchValDraft } = initValContent(
 *   config,
 *   valModules,
 * );
 * ```
 *
 * ```astro
 * ---
 * // src/pages/index.astro
 * import { fetchVal } from "../val/val.server";
 * import homeVal from "./_index.val";
 * const home = await fetchVal(Astro, homeVal);
 * ---
 * <h1>{home.title}</h1>
 * ```
 */
export function initValContent(
  config: ValConfig,
  valModules: ValModules,
  opts?: ValServerOptions,
): {
  /** The content of a module, or of several: the draft for an editor. */
  fetchVal: <T extends Resolvable>(
    context: ValAstroContext,
    selector: T,
  ) => Promise<ResolvedVal<T>>;
  /** One entry of a `s.record(...).jsonValues()` module, read by its key. */
  fetchValKey: <T extends ResolvableModule>(
    context: ValAstroContext,
    selector: T,
    key: string,
  ) => Promise<JsonEntryContentOf<T> | undefined>;
  /**
   * The content of the page being rendered: the entry of a router module
   * (`s.router(astroRouter, ...)`) for this request's parameters, or `null`
   * when there is none - which is the page's cue to answer 404.
   */
  fetchValRoute: <T extends ResolvableModule>(
    context: ValAstroContext,
    selector: T,
    params?: AstroRouteParams,
  ) => Promise<RouteValueOf<T>>;
  /** The URL `fetchValRoute` would look up, or `null` if no page has it. */
  fetchValRouteUrl: <T extends ResolvableModule>(
    context: ValAstroContext,
    selector: T,
    params?: AstroRouteParams,
  ) => Promise<string | null>;
  /**
   * What the Studio needs to know about this render to keep its preview
   * current: whether it is a draft, and of which modules at which version.
   * Hand it to `<ValScript>`'s `draft`, or to `startVal` yourself.
   */
  fetchValDraft: (context: ValAstroContext) => Promise<ValPageDraft>;
} {
  const runtime: ReaderRuntime = keptOnce(() =>
    createValRuntime(
      valModules,
      "/api/val",
      valApiOptions(config, opts),
      config,
    ),
  );

  const envOf = async (
    context: ValAstroContext,
    where: string | undefined,
  ): Promise<ReadEnv> => {
    const request = requestOf(context);
    const { enabled, draft } = await draftForRequest({
      runtime,
      isEnabled: request.isEnabled,
      getCookies: request.getCookies,
      ...(where !== undefined
        ? { modules: { getHeaders: request.getHeaders }, where }
        : {}),
    });
    return readEnv(enabled, draft);
  };

  const read = async <T extends Resolvable>(
    context: ValAstroContext,
    selector: T,
    readOpts?: { entries?: boolean },
  ): Promise<ResolvedVal<T>> => {
    const env = await envOf(context, WHERE);
    return (
      await awaitResolved((settled) =>
        resolveVal(selector, env, { settled, ...readOpts }),
      )
    ).value;
  };

  const readKey = async <T extends ResolvableModule>(
    context: ValAstroContext,
    selector: T,
    key: string,
  ): Promise<JsonEntryContentOf<T> | undefined> => {
    const env = await envOf(context, undefined);
    return (
      await awaitResolved((settled) =>
        resolveValEntry(selector, key, env, { settled }),
      )
    ).value;
  };

  const routeUrl = (
    context: ValAstroContext,
    selector: ResolvableModule,
    params: AstroRouteParams | undefined,
    methodName: string,
  ): string | null => {
    const valModule = Internal.resolveViewedModule<SourceObject>(selector);
    const path = valModule && Internal.getValPath(valModule);
    if (!path) {
      Internal.log.error(
        `${methodName} can only be used with a Val module (details: no Val path found).`,
      );
      return null;
    }
    return valRouteUrl(path, params ?? context.params, methodName);
  };

  return {
    fetchVal: (context, selector) => read(context, selector),
    fetchValKey: readKey,
    async fetchValRoute<T extends ResolvableModule>(
      context: ValAstroContext,
      selector: T,
      params?: AstroRouteParams,
    ): Promise<RouteValueOf<T>> {
      // `RouteValueOf` is a conditional type, which nothing can be checked
      // against while `T` is open: asserted here as the other bindings do,
      // once, so the reads below stay checked.
      const found = (entry: unknown) =>
        (entry === undefined ? null : entry) as RouteValueOf<T>;
      const url = routeUrl(context, selector, params, "fetchValRoute");
      if (url === null) {
        return found(null);
      }
      const valModule = Internal.resolveViewedModule<SourceObject>(selector);
      if (
        isJsonValuesRecordSchema(valModule && Internal.getSchema(valModule))
      ) {
        // Its entries are files of their own: read the one, not the module.
        return found(await readKey(context, selector, url));
      }
      return found(entryOf(await read(context, selector), url));
    },
    async fetchValRouteUrl(context, selector, params) {
      const url = routeUrl(context, selector, params, "fetchValRouteUrl");
      if (url === null) {
        return null;
      }
      const pages = await read(context, selector, { entries: false });
      return entryOf(pages, url) === null ? null : url;
    },
    async fetchValDraft(context) {
      const request = requestOf(context);
      const changes = await readDraftChanges({
        runtime,
        isEnabled: request.isEnabled,
        getCookies: request.getCookies,
      });
      if (changes === null) {
        return { draftMode: false, holds: [], holdsVersions: {} };
      }
      const holds: ModuleFilePath[] = [];
      for (const { path } of changes.reads) {
        holds.push(path);
      }
      return { draftMode: true, holds, holdsVersions: changes.versions };
    },
  };
}

/** A router module's entry for one URL: `null` when it has none. */
function entryOf(pages: unknown, url: string): unknown {
  if (typeof pages !== "object" || pages === null || Array.isArray(pages)) {
    return null;
  }
  if (!Object.prototype.hasOwnProperty.call(pages, url)) {
    return null;
  }
  const entry: unknown = Reflect.get(pages, url);
  return entry ?? null;
}
