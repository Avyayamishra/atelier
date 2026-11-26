/**
 * ATELIER — THE NETWORK JOURNAL (privacy layer)
 *
 * The studio's promise is that everything runs on this device, and that the
 * only requests which may ever leave it are the app's own AI advisory
 * routes — taken only after the user consents. This module is the witness
 * to that promise. The moment the client bundle loads it quietly wraps
 * the three channels app code could ever call out through (fetch,
 * XMLHttpRequest, navigator.sendBeacon) and files one entry for every
 * destination that is NOT internal app traffic:
 *
 *   - calls to the advisory routes (/api/interpret, /api/dashboard-brief,
 *     /api/assistant/…) are recorded with ai: true — the sanctioned ones,
 *     the only network the studio ever does;
 *   - any request to another origin is recorded with ai: false — none of
 *     these are expected, so every entry is worth a raised eyebrow.
 *
 * Observation is wrapped so it can never break the observed: the wrappers
 * never throw, never alter, never block, and nothing is persisted — the
 * journal describes THIS session only, and stays on the device.
 */

/** One observed outbound request, exactly as it left the browser. */
export interface NetworkJournalEntry {
  /** epoch milliseconds — when the request was observed */
  at: number;
  /** the destination URL exactly as the caller wrote it */
  url: string;
  /** true for the AI advisory routes (made only with user consent) */
  ai: boolean;
}

/** The session's journal, as the diagnostics room reads it. */
export interface NetworkJournalSnapshot {
  entries: ReadonlyArray<NetworkJournalEntry>;
  outboundCount: number;
}

/** The advisory routes — the only calls that may ever leave the device. */
const ADVISORY_PATHS: readonly string[] = [
  "/api/interpret",
  "/api/dashboard-brief",
  "/api/assistant/",
];

/**
 * Enough head-room for one honest session; a leaky loop must not turn the
 * witness itself into a memory problem.
 */
const MAX_ENTRIES = 512;

/** A window flag so an HMR reload never wraps the wrappers twice. */
const INSTALL_FLAG = "__atelierNetworkJournal";

const entries: NetworkJournalEntry[] = [];
let installed = false;

function isAdvisory(pathname: string): boolean {
  return ADVISORY_PATHS.some((path) =>
    path.endsWith("/") ? pathname.startsWith(path) : pathname === path,
  );
}

/** The destination of a fetch / XHR / beacon argument, or null when opaque. */
function targetHref(target: unknown): string | null {
  if (typeof target === "string") return target;
  if (typeof URL !== "undefined" && target instanceof URL) return target.href;
  if (typeof Request !== "undefined" && target instanceof Request) return target.url;
  return null;
}

/**
 * File one destination. Internal app traffic (chunks, hydration, local
 * assets) is ignored; advisory calls are filed as AI; anything leaving the
 * origin is filed as an outsider.
 */
function observe(href: string): void {
  try {
    let ai = false;
    let outbound = true;
    if (typeof location !== "undefined") {
      const parsed = new URL(href, location.href);
      if (parsed.origin === location.origin) {
        ai = isAdvisory(parsed.pathname);
        outbound = ai;
      }
    }
    if (outbound && entries.length < MAX_ENTRIES) {
      entries.push({ at: Date.now(), url: href, ai });
    }
  } catch {
    /* an unparsable destination never made a request; the journal stays calm */
  }
}

/** Wrap the three outbound channels, once, client-side only. */
function install(): void {
  if (installed || typeof window === "undefined") return;
  const flag = window as unknown as { [INSTALL_FLAG]?: boolean };
  if (flag[INSTALL_FLAG]) {
    installed = true; // the previous instance of this module already watches
    return;
  }

  try {
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const href = targetHref(input);
      if (href !== null) observe(href);
      return nativeFetch(input, init);
    };
  } catch {
    /* keep the native channel if the wrapper cannot be placed */
  }

  try {
    if (typeof XMLHttpRequest !== "undefined") {
      const prototype = XMLHttpRequest.prototype as unknown as {
        open: (
          this: XMLHttpRequest,
          method: string,
          url: string | URL,
          ...rest: unknown[]
        ) => void;
      };
      const nativeOpen = prototype.open;
      prototype.open = function patchedOpen(
        this: XMLHttpRequest,
        method: string,
        url: string | URL,
        ...rest: unknown[]
      ): void {
        const href = targetHref(url);
        if (href !== null) observe(href);
        nativeOpen.call(this, method, url, ...rest);
      };
    }
  } catch {
    /* older engines without a writable prototype stay unwatched here */
  }

  try {
    const nav = navigator as Navigator & {
      sendBeacon?: (url: string | URL, data?: BodyInit | null) => boolean;
    };
    if (typeof nav.sendBeacon === "function") {
      const nativeBeacon = nav.sendBeacon.bind(navigator);
      nav.sendBeacon = (url: string | URL, data?: BodyInit | null): boolean => {
        const href = targetHref(url);
        if (href !== null) observe(href);
        return nativeBeacon(url, data);
      };
    }
  } catch {
    /* a locked-down navigator simply keeps its native beacon */
  }

  flag[INSTALL_FLAG] = true;
  installed = true;
}

// Watch from the first moment this bundle is alive on the client. On the
// server there is no window and nothing to watch — install() is a no-op.
install();

/**
 * The session's outbound traffic, copied out for the reader: entries are
 * the requests that left the app (advisory calls flagged ai: true), and
 * outboundCount is their number. Reading never mutates the journal.
 */
export function getNetworkJournal(): NetworkJournalSnapshot {
  install(); // idempotent — a late first reader still finds the wrappers in place
  return { entries: entries.slice(), outboundCount: entries.length };
}
