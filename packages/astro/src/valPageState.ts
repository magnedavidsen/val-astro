import type { ValConfig } from "@valbuild/core";
import type { ValPageDraft } from "./ValPageDraft";

/** The element `valHead` writes and `startVal` reads. */
export const VAL_PAGE_ELEMENT_ID = "val-page";

/** What the server tells Val's script about the page it rendered. */
export type ValPageState = {
  config: ValConfig;
  draft: ValPageDraft;
  /** The version of the Studio's app the API serves: part of its address. */
  uiVersion: string | null;
  /** This package's version, which the bridge tells the Studio. */
  version: string | null;
};
