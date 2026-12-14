import { Internal, type ModuleFilePath } from "@valbuild/core";
import { VAL_APP_PATH, VAL_OVERLAY_ID } from "@valbuild/ui";
import type { ValPageState } from "../valPageState";
import { startStaleRefresh } from "./staleRefresh";

const ROUTE = "/api/val";

/**
 * Val's menu on the site itself: what an editor sees on a page outside the
 * Studio, once Val is turned on in their browser.
 *
 * The menu is Val's own app, the one the Studio is, mounted in an element
 * this adds to the page. It and the page talk through events on `window`,
 * the same ones on every binding:
 *
 * - `val-overlay-provider`, from the app: that it is ready, and that the
 *   editor switched the preview of their draft on or off.
 * - `val-overlay-spa`, to the app: whether this page is that preview, and of
 *   which modules at which version.
 * - `val-event`, from the app: the draft as the app holds it, module by
 *   module, and how far the server has it.
 *
 * Two things differ from the React bindings, for one reason: an Astro page is
 * HTML made on the server, with no content in the browser to patch.
 * Switching the preview is a navigation through the API, which sets the
 * cookie and sends the browser back here, where the React bindings do it in a
 * hidden frame and re-render. And the page follows the draft by being fetched
 * again once the server has the edit (`startStaleRefresh`).
 *
 * Returns the stop.
 */
export function startOverlay(state: ValPageState): () => void {
  const { draft } = state;
  let stopped = false;

  const refresh = startStaleRefresh({
    draft,
    refresh: () => window.location.reload(),
    pending: () => {},
    // Nothing is typed into this page: fields are edited in the menu.
    busy: () => false,
  });

  const sayDraftMode = () => {
    window.dispatchEvent(
      new CustomEvent("val-overlay-spa", {
        detail: {
          type: "draftMode",
          value: draft.draftMode,
          holds: draft.holds,
          holdsVersions: draft.holdsVersions,
        },
      }),
    );
  };

  const onProvider = (event: Event) => {
    if (!(event instanceof CustomEvent)) return;
    const detail: unknown = event.detail;
    if (typeof detail !== "object" || detail === null || !("type" in detail)) {
      return;
    }
    if (detail.type === "spa-ready") {
      sayDraftMode();
      return;
    }
    if (
      detail.type === "draftMode" &&
      "value" in detail &&
      typeof detail.value === "boolean" &&
      detail.value !== draft.draftMode
    ) {
      window.dispatchEvent(
        new CustomEvent("val-overlay-spa", {
          detail: { type: "draftModeLoading", value: true },
        }),
      );
      window.location.assign(
        `${ROUTE}/draft/${detail.value ? "enable" : "disable"}?redirect_to=${encodeURIComponent(window.location.href)}`,
      );
    }
  };

  const onValEvent = (event: Event) => {
    if (stopped || !(event instanceof CustomEvent)) return;
    const detail: unknown = event.detail;
    if (typeof detail !== "object" || detail === null || !("type" in detail)) {
      return;
    }
    if (detail.type === "sources-synced") {
      refresh.sourcesSynced();
    } else if (detail.type === "confirmed") {
      const seq = "seq" in detail ? detail.seq : null;
      refresh.confirmed(typeof seq === "number" ? seq : null);
    } else if (
      detail.type === "source-update" &&
      "moduleFilePath" in detail &&
      isModuleFilePath(detail.moduleFilePath)
    ) {
      refresh.sourceUpdate(
        detail.moduleFilePath,
        "read" in detail ? detail.read : undefined,
      );
    }
  };

  window.addEventListener("val-overlay-provider", onProvider);
  window.addEventListener("val-event", onValEvent);

  const container = document.createElement("div");
  container.id = VAL_OVERLAY_ID;
  document.body.appendChild(container);

  const src = `${ROUTE}/static${state.uiVersion ? `/${state.uiVersion}` : ""}${VAL_APP_PATH}`;
  const loaded = document.querySelector(
    `script[data-val-script="${CSS.escape(src)}"]`,
  );
  if (loaded === null) {
    const script = document.createElement("script");
    script.type = "module";
    script.crossOrigin = "anonymous";
    script.src = src;
    script.dataset["valScript"] = src;
    script.addEventListener("error", () => {
      Internal.log.error(
        `Val's menu could not be loaded from ${src}. Is the Val API served at ${ROUTE} (src/pages/api/val/[...path].ts)?`,
      );
    });
    document.head.appendChild(script);
  } else {
    // The app is already running (a page swapped in by a client router):
    // ask it to mount in the element just added.
    window.dispatchEvent(new CustomEvent("val-append-overlay"));
  }
  // In case the app was ready before this listened.
  sayDraftMode();

  return () => {
    stopped = true;
    refresh.stop();
    window.removeEventListener("val-overlay-provider", onProvider);
    window.removeEventListener("val-event", onValEvent);
    container.remove();
  };
}

function isModuleFilePath(value: unknown): value is ModuleFilePath {
  return typeof value === "string" && value.startsWith("/");
}
