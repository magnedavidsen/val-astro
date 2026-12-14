import type { ModuleFilePath } from "@valbuild/core";

/**
 * What one render of a page tells the Studio's preview about itself: the
 * answer of `fetchValDraft(Astro)`, carried to the browser by `<ValScript>`.
 *
 * An Astro page is HTML made on the server, so - unlike a React page - it has
 * no content in the browser to patch when an editor types. It says instead
 * which draft it was made from, and the bridge fetches the page again when the
 * Studio says that draft has moved.
 */
export type ValPageDraft = {
  /** Whether this render read the editor's draft at all. */
  draftMode: boolean;
  /** The modules the draft changes: what this page was rendered with. */
  holds: ModuleFilePath[];
  /** The version each of them was at. */
  holdsVersions: Partial<
    Record<ModuleFilePath, { schema: string; base: string; chain: string }>
  >;
};
