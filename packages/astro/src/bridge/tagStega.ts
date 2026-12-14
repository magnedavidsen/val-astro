import { Internal } from "@valbuild/core";
import {
  VERCEL_STEGA_REGEX,
  vercelStegaDecodeAll,
  vercelStegaSplit,
} from "@vercel/stega";

/**
 * Edit tags, moved from the page's text to `data-val-path`.
 *
 * In React a patched JSX runtime does this as the elements are made
 * (`autoTagJSX.ts` in `@valbuild/react`): a string that carries an edit tag
 * -- the invisible characters `stegaEncode` appends, naming the content's
 * path -- is cleaned, and the element it is rendered in gets the path as
 * `data-val-path`. Astro writes HTML on the server and has no such hook, so
 * the tags arrive in the HTML and are moved here, in the browser, before the
 * canvas bridge looks for what Val has on the page.
 *
 * The rules are `autoTagJSX`'s, so a path is found on the same element
 * whichever binding rendered it:
 *
 * - A tag in a text is its PARENT element's (what a string child of an
 *   intrinsic element is there, and a fragment's text likewise).
 * - A tag in an attribute is the element's own.
 * - Several paths on one element are joined with `,` and each is there once:
 *   what `Internal.splitJoinedSourcePaths` splits again.
 *
 * One difference: an element that already has a `data-val-path` keeps it and
 * gets the new paths added. `autoTagJSX` leaves such an element as it is,
 * because there the attribute was written by hand for that element; here it
 * may as well be this function's own from a moment ago, with more text
 * streamed in since.
 */

/**
 * The attributes a tag is looked for in: the ones that hold words a person
 * reads, and the addresses content is commonly bound to (a tag left in an
 * `href` is a link that goes nowhere). Not `content` on a `<meta>`, and not
 * every attribute: `class`, `id` and `data-*` are the site's own, and are
 * read by its scripts as they were written.
 */
const TAGGED_ATTRIBUTES: ReadonlySet<string> = new Set([
  "alt",
  "title",
  "placeholder",
  "aria-label",
  "aria-description",
  "aria-placeholder",
  "aria-valuetext",
  "label",
  "value",
  "href",
  "src",
  "poster",
]);

/** What is not the page's text: never read, and never written to. */
const NOT_TEXT = "script, style, template, noscript";

/**
 * A framework island Astro rendered on the server and has not hydrated yet:
 * it takes its `ssr` attribute off when it has.
 */
const UNHYDRATED_ISLAND = "astro-island[ssr]";

/** The paths the edit tags in `value` name, or none when it carries no tag of Val's. */
function pathsIn(value: string): string[] {
  // `match`, not `test`: the expression is global, and `test` would start
  // where the last string it was asked about ended.
  if (value.match(VERCEL_STEGA_REGEX) === null) return [];
  const paths: string[] = [];
  // ALL of them: one text can be several fields, `{first} {last}`.
  const decoded: unknown = vercelStegaDecodeAll(value);
  if (!Array.isArray(decoded)) return paths;
  for (const payload of decoded) {
    const data: unknown = Reflect.get(Object(payload), "data");
    const valPath: unknown = Reflect.get(Object(data), "valPath");
    if (typeof valPath === "string" && valPath !== "") paths.push(valPath);
  }
  return paths;
}

/** Add `paths` to what `element` carries already, each once. */
function addPaths(element: Element, paths: readonly string[]): void {
  const attribute = element.getAttribute("data-val-path");
  const carried: string[] = attribute
    ? Internal.splitJoinedSourcePaths(attribute)
    : [];
  const all = Array.from(new Set([...carried, ...paths])).join(",");
  // Written only when it differs: an attribute set to what it holds is
  // still a mutation, and somebody is watching.
  if (all !== attribute) element.setAttribute("data-val-path", all);
}

/**
 * Whether what is on `element` may be rewritten.
 *
 * Not inside an island that has not hydrated: the framework compares the
 * text it renders with the text it finds, and the text it renders has the
 * tag in it -- taking it out is a hydration mismatch, which React answers by
 * throwing the server's markup away. So there the element gets its path and
 * keeps its text, and is cleaned once the island says it has hydrated (the
 * watcher hears `ssr` go). A `data-val-path` the framework did not render is
 * at most a development-only warning about an extra attribute.
 */
function mayRewrite(element: Element): boolean {
  return element.closest(UNHYDRATED_ISLAND) === null;
}

function tagText(text: Node): void {
  const element = text.parentElement;
  const value = text.nodeValue;
  if (element === null || !value) return;
  const paths = pathsIn(value);
  if (paths.length === 0) return;
  addPaths(element, paths);
  if (mayRewrite(element)) text.nodeValue = vercelStegaSplit(value).cleaned;
}

function tagAttributes(element: Element): void {
  // A copy: the attributes are written to as they are read.
  for (const attribute of Array.from(element.attributes)) {
    if (!TAGGED_ATTRIBUTES.has(attribute.name)) continue;
    const paths = pathsIn(attribute.value);
    if (paths.length === 0) continue;
    addPaths(element, paths);
    if (mayRewrite(element)) {
      element.setAttribute(
        attribute.name,
        vercelStegaSplit(attribute.value).cleaned,
      );
    }
  }
}

function isElement(node: Node): node is Element {
  return node.nodeType === Node.ELEMENT_NODE;
}

/** `node` and everything in it. */
function tagNode(node: Node): void {
  const within = isElement(node) ? node : node.parentElement;
  if (within !== null && within.closest(NOT_TEXT) !== null) return;
  if (node.nodeType === Node.TEXT_NODE) {
    tagText(node);
    return;
  }
  const doc = node.ownerDocument ?? node;
  if (!(doc instanceof Document)) return;
  const walker = doc.createTreeWalker(
    node,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    (candidate) =>
      // Rejected, not skipped: nothing inside a script is the page's text.
      isElement(candidate) && candidate.matches(NOT_TEXT)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  );
  for (
    let current: Node | null = walker.currentNode;
    current !== null;
    current = walker.nextNode()
  ) {
    if (isElement(current)) tagAttributes(current);
    else tagText(current);
  }
}

/**
 * Move every edit tag in `root` to `data-val-path` on the element that shows
 * it, and take it out of the text. Safe to call again: what was cleaned has
 * no tag left, and a path an element carries is not added twice.
 */
export function tagStega(root: ParentNode = document): void {
  tagNode(root);
}

/**
 * {@link tagStega}, now and whenever `root` changes: HTML that streams in,
 * an island that hydrates, a script that writes content.
 *
 * Coalesced into one animation frame (a timer where there are no frames),
 * and only what changed is read again. Its own writes are no news to it:
 * `data-val-path` is not watched, and the records of the texts it cleaned
 * are taken off the queue before it returns -- left there they would be read
 * again, finding nothing, once per write.
 *
 * Returns the stop.
 */
export function watchStega(root: ParentNode = document): () => void {
  const changed = new Set<Node>();
  let scheduled: { cancel: () => void } | null = null;
  const run = () => {
    scheduled = null;
    const nodes = Array.from(changed);
    changed.clear();
    for (const node of nodes) {
      // Gone again before it was read.
      if (node.isConnected) tagNode(node);
    }
    observer.takeRecords();
  };
  const schedule = () => {
    if (scheduled !== null) return;
    if (typeof requestAnimationFrame === "function") {
      const frame = requestAnimationFrame(run);
      scheduled = { cancel: () => cancelAnimationFrame(frame) };
    } else {
      const timer = setTimeout(run, 16);
      scheduled = { cancel: () => clearTimeout(timer) };
    }
  };
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "childList") {
        record.addedNodes.forEach((node) => changed.add(node));
      } else {
        // A text that changed, an attribute that did, or an island that
        // hydrated (`ssr` went): its whole content may be cleaned now.
        changed.add(record.target);
      }
    }
    if (changed.size > 0) schedule();
  });
  tagNode(root);
  observer.observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: [...TAGGED_ATTRIBUTES, "ssr"],
  });
  return () => {
    observer.disconnect();
    scheduled?.cancel();
    scheduled = null;
    changed.clear();
  };
}
