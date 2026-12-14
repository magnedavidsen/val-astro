import { Internal, type ModuleFilePath } from "@valbuild/core";

import type { ValPageDraft } from "../ValPageDraft";

export type { ValPageDraft };

/** A module's version, as `holdsVersions` and a relayed read carry it. */
type Version = { schema: string; base: string; chain: string };

/** How many refreshes in a row may fail to make the page current. */
export const MAX_REFRESHES = 3;

/**
 * How long a stale page waits to hear how far the server is before it
 * refreshes anyway, where nothing has said the server tells.
 */
export const CONFIRM_WAIT_MS = 500;

/** Where the refreshes that did not help are counted, across documents. */
export const REFRESHES_STORAGE_KEY = "val-canvas-refreshes";

/** The last refresh: for which stale modules, which in a row, at which `seq`. */
type Attempt = { key: string; count: number; seq: number | null };

export type StaleRefresh = {
  /** The Studio relayed a module: `sourceUpdate`. */
  sourceUpdate(moduleFilePath: ModuleFilePath, read: unknown): void;
  /** The Studio has relayed all it holds: `sourcesSynced`. */
  sourcesSynced(): void;
  /** The server holds the editor's changes up to `seq`: `confirmed`. */
  confirmed(seq: number | null): void;
  /**
   * Call `shown` once this document shows what the Studio holds: now, unless
   * it is stale. A stale document is replaced by the refresh, and what waited
   * goes with it -- the Studio asks the next one -- unless the refresh
   * re-rendered this very document (a promise that resolved).
   */
  whenCurrent(shown: () => void): void;
  /** What `busy` said is over: a refresh held back for it is made now. */
  resume(): void;
  stop(): void;
};

/**
 * Keeping a server-rendered page in step with the Studio, without a store.
 *
 * In React the Studio's content is relayed into the page's client store and
 * the hooks re-render (`sourceUpdate`), and what the server rendered is read
 * again once the server has the edit (`confirmed`, `startRefreshLoop` in
 * `@valbuild/react`). An Astro page has only the second half: its HTML is
 * the server's, whole. So a relayed module is never applied here. It is
 * evidence: the Studio sends a module only when the page does not hold it at
 * the Studio's version (`holdsVersions` in `ready`), so one that arrives --
 * at another version than this document was rendered with -- says the
 * document is stale. Then:
 *
 * - **Refresh when the server has the change, not when it is typed.** On
 *   `confirmed`, as the React loop does: a refresh sent when the edit
 *   arrived raced the write and came back without it.
 * - **A server that does not say how far it is** (`seq: null`, and then no
 *   `confirmed` per edit at all) is asked {@link CONFIRM_WAIT_MS} after the
 *   last module arrived. Once a `seq` has been told, a later one is waited
 *   for instead: the server orders its versions, and a refresh ahead of it
 *   is the race again.
 * - **Never the same question twice.** A refresh is another document, which
 *   starts from nothing, so the last attempt is kept in `sessionStorage`:
 *   the stale modules and their versions, the `seq` it was made at, and how
 *   many in a row. A document that is stale for the same modules at the
 *   `seq` its own refresh was made at waits for the server to move rather
 *   than ask again. And after {@link MAX_REFRESHES} that changed nothing --
 *   a module the Studio relays that this page's server does not read as a
 *   draft -- it stops, says so once, and stays as it is until the Studio
 *   relays something else.
 * - **Not under a caret.** While a text is typed in on the page, the
 *   refresh is held back until the edit ends: each key is an edit, and a
 *   page replaced on each takes the caret with it.
 *
 * A page rendered with draft mode off is never stale: what the Studio
 * relays is the draft, which a refresh would not show either.
 */
export function startStaleRefresh(options: {
  draft: ValPageDraft;
  refresh: () => void | Promise<void>;
  /** Tell the Studio whether the page is refreshing: `refreshing`. */
  pending: (pending: boolean) => void;
  /**
   * Whether the page must not be replaced right now: a text is being typed
   * in on it, and every key typed is an edit the server then confirms. The
   * refresh waits for {@link StaleRefresh.resume}.
   */
  busy: () => boolean;
}): StaleRefresh {
  const held = new Map<string, Version>();
  for (const [path, version] of Object.entries(options.draft.holdsVersions)) {
    if (isVersion(version)) held.set(path, version);
  }
  /** What the Studio holds that this document was not rendered with. */
  const stale = new Map<ModuleFilePath, Version | null>();
  const waiting: (() => void)[] = [];
  /** Whether a `confirmed` has carried a `seq`: the server orders its versions. */
  let ordered = false;
  /** A `confirmed` that arrived while a refresh was out. */
  let confirmedMeanwhile: { seq: number | null } | null = null;
  /** A refresh that was due while the page was {@link options.busy}. */
  let heldBack: { seq: number | null } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight = false;
  let stopped = false;
  /** The stale modules the give-up was last said for: said once each. */
  let gaveUpFor: string | null = null;
  let saidNoStorage = false;

  const clearTimer = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const current = () => {
    if (stale.size > 0) return;
    clearTimer();
    for (const shown of waiting.splice(0)) shown();
  };
  const giveUp = (key: string) => {
    options.pending(false);
    if (gaveUpFor === key) return;
    gaveUpFor = key;
    Internal.log.warn(
      `The preview was reloaded ${MAX_REFRESHES} times and still does not show the Studio's content of ${Array.from(stale.keys()).join(", ")}, so it has stopped reloading. It shows the content this page was last rendered with. Reload the Studio to try again. If it keeps happening, this page's server is not reading the draft of those modules: check that draft mode is on for it.`,
    );
  };

  const attempt = (seq: number | null) => {
    clearTimer();
    if (stopped || stale.size === 0) return;
    if (inFlight) {
      confirmedMeanwhile = { seq };
      return;
    }
    if (options.busy()) {
      heldBack = { seq };
      return;
    }
    const key = keyOf(stale);
    const last = readAttempt();
    const again = last !== null && last !== "unavailable" && last.key === key;
    // The refresh that made this document was made at this very version of
    // the server, and it is stale all the same: the server has to move.
    if (again && seq !== null && last.seq === seq) return;
    if (again && last.count >= MAX_REFRESHES) {
      giveUp(key);
      return;
    }
    if (
      last === "unavailable" ||
      !writeAttempt({ key, count: again ? last.count + 1 : 1, seq })
    ) {
      // Nothing would remember the refreshes that did not help, and a
      // refresh that never helps would then reload the page for ever.
      options.pending(false);
      if (!saidNoStorage) {
        saidNoStorage = true;
        Internal.log.warn(
          "The preview does not reload by itself to show a change: this page cannot use sessionStorage, which is what keeps it from reloading without end. Reload the preview to see the change.",
        );
      }
      return;
    }
    const asked = new Map(stale);
    inFlight = true;
    options.pending(true);
    const settled = (shows: boolean) => {
      if (stopped) return;
      inFlight = false;
      if (shows) {
        // The same document, rendered again with what the server held:
        // it holds what it was asked for, unless that moved meanwhile.
        for (const [path, version] of asked) {
          if (stale.get(path) !== version) continue;
          stale.delete(path);
          if (version !== null) held.set(path, version);
        }
      }
      options.pending(false);
      current();
      const next = confirmedMeanwhile;
      confirmedMeanwhile = null;
      if (stale.size === 0) return;
      if (next !== null) attempt(next.seq);
      else if (!ordered)
        timer = setTimeout(() => attempt(null), CONFIRM_WAIT_MS);
    };
    let done: void | Promise<void>;
    try {
      done = options.refresh();
    } catch (error) {
      Internal.log.warn("The preview could not be refreshed.", error);
      settled(false);
      return;
    }
    // Nothing to wait for: a reload, and this document is on its way out.
    if (done === undefined) return;
    done.then(
      () => settled(true),
      (error: unknown) => {
        Internal.log.warn("The preview could not be refreshed.", error);
        settled(false);
      },
    );
  };

  return {
    sourceUpdate(moduleFilePath, read) {
      if (stopped || !options.draft.draftMode) return;
      const sent = versionOf(read);
      const mine = held.get(moduleFilePath);
      if (sent !== null && mine !== undefined && sameVersion(sent, mine)) {
        // What this document was rendered with after all (an undo).
        stale.delete(moduleFilePath);
        current();
        return;
      }
      stale.set(moduleFilePath, sent);
      if (ordered) return;
      clearTimer();
      timer = setTimeout(() => attempt(null), CONFIRM_WAIT_MS);
    },
    sourcesSynced() {
      // Caught up with nothing to show for it: this document is current,
      // and whatever was counted before it is over.
      if (stale.size === 0) forgetAttempt();
    },
    confirmed(seq) {
      if (stopped) return;
      if (seq !== null) ordered = true;
      if (stale.size === 0) {
        forgetAttempt();
        return;
      }
      attempt(seq);
    },
    whenCurrent(shown) {
      if (stale.size === 0) shown();
      else waiting.push(shown);
    },
    resume() {
      const due = heldBack;
      heldBack = null;
      if (due !== null) attempt(due.seq);
    },
    stop() {
      stopped = true;
      clearTimer();
      waiting.length = 0;
    },
  };
}

function isVersion(value: unknown): value is Version {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "schema") === "string" &&
    typeof Reflect.get(value, "base") === "string" &&
    typeof Reflect.get(value, "chain") === "string"
  );
}

/**
 * The version of a relayed read (`ModuleRead` in `@valbuild/shared`, whose
 * type lives behind zod and is not for a visitor's bundle), or `null` where
 * it carries none.
 */
function versionOf(read: unknown): Version | null {
  const version: unknown = Reflect.get(Object(read), "version");
  if (!isVersion(version)) return null;
  // Only the three: the key below is made of them.
  return { schema: version.schema, base: version.base, chain: version.chain };
}

/** As `sameModuleVersion` in `@valbuild/shared`: the same content. */
function sameVersion(a: Version, b: Version): boolean {
  return a.schema === b.schema && a.base === b.base && a.chain === b.chain;
}

/** The stale modules and the versions the Studio holds them at, as one string. */
function keyOf(stale: ReadonlyMap<string, Version | null>): string {
  return Array.from(stale)
    .map(([path, version]) =>
      JSON.stringify([
        path,
        version === null ? null : [version.schema, version.base, version.chain],
      ]),
    )
    .sort()
    .join("|");
}

/** The last attempt, `null` when there is none, or that it cannot be known. */
function readAttempt(): Attempt | null | "unavailable" {
  let stored: string | null;
  try {
    stored = window.sessionStorage.getItem(REFRESHES_STORAGE_KEY);
  } catch {
    return "unavailable";
  }
  if (stored === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(stored);
  } catch {
    return null;
  }
  const key: unknown = Reflect.get(Object(parsed), "key");
  const count: unknown = Reflect.get(Object(parsed), "count");
  const seq: unknown = Reflect.get(Object(parsed), "seq");
  if (typeof key !== "string" || typeof count !== "number") return null;
  return { key, count, seq: typeof seq === "number" ? seq : null };
}

/** Whether it was written: full, or refused, and the refresh is not counted. */
function writeAttempt(attempt: Attempt): boolean {
  try {
    window.sessionStorage.setItem(
      REFRESHES_STORAGE_KEY,
      JSON.stringify(attempt),
    );
    return true;
  } catch {
    return false;
  }
}

function forgetAttempt(): void {
  try {
    window.sessionStorage.removeItem(REFRESHES_STORAGE_KEY);
  } catch {
    // Not available: there was nothing to forget.
  }
}
