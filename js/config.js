/*
 * Suppliers: everything a maintainer may change. No secrets: the site is public.
 *
 * Suppliers only reads. Every Lark call runs as the person who logged in (their own
 * user token, about 2 hours), so they see exactly the procurement rows Lark lets them see.
 *
 * For local testing you can point the page at another connection service, per tab:
 *   http://127.0.0.1:9125/?lark=http://127.0.0.1:8001     (?reset clears it)
 * or under Settings > Advanced. Both work only on a local page and show a red badge.
 *   http://127.0.0.1:9125/?ce=http://127.0.0.1:8002       the line-item service (Line Items tab)
 *   http://127.0.0.1:9125/?price=http://127.0.0.1:8003    the price research service (Pricing search)
 * Preview mode (?preview, local page only) runs on tests/fixture.json, a made-up sample. On the
 * Pricing search views it replays tests/price-fixtures/ (?preview=price-slow, =price-error,
 * =price-empty and =price-login show the other states).
 */

/* version: bump it with every release and add an entry to CHANGELOG.md (newest first, same number).
   The top bar shows it beside the name. */
export const APP = { name: "Suppliers", key: "suppliers", version: "1.6.5", env: "live" };   // env: "live" | "test"
export const ENV_LABEL = APP.env === "test" ? "Test copy" : "";   // display only, never a gate

export const SERVICES = {   // hosted defaults; `min` and `headers` are checked on every wake
  // The shared Lark proxy reports no version yet, so only its name is checked (min: "").
  // The Lark proxy (tech/lark-proxy) runs in two places, tried in this order: Cloudflare Workers
  // (never sleeps), then Render (the backup). Both must be in index.html's connect-src.
  lark: { urls: ["https://lark-proxy.stephen-lin.workers.dev", "https://lark-proxy-dwiw.onrender.com"],
          service: "lark-cors-proxy", min: "2.0.0", headers: ["Authorization"] },
  // The Line Items tab: CE line items from anthropic-ce (tech/anthropic-ce, GET /lines, Cloudflare D1).
  // Cloudflare only, on purpose: there is no Render copy of this, and the tab is hidden whenever the
  // Lark proxy above is on its Render backup. Must be in index.html's connect-src.
  ce: { urls: ["https://anthropic-ce.stephen-lin.workers.dev"],
        service: "anthropic-ce", min: "1.2.0", headers: ["Authorization"] },
  // Pricing search: the price research service (tech/anthropic-price-service, Cloudflare Workers), which
  // holds the Anthropic key and checks the Lark login. Woken only when a Pricing search view opens.
  // Suppliers' addresses must be in its ALLOWED_ORIGINS. Must be in index.html's connect-src.
  price: { urls: ["https://anthropic-price-service.stephen-lin.workers.dev"],
           service: "price-research", min: "0.7.0", headers: ["Content-Type", "Authorization"] },
};

// The same Lark app as Fetch and Polaris; the Lark proxy holds its secret. Every address
// Suppliers is opened from must be a Redirect URL on this app (http://127.0.0.1:9125/ locally).
export const LARK = {
  appId: "cli_aab0716138b8ded3",
  scopes: "bitable:app",
  api: "https://open.larksuite.com/open-apis",
  authorize: "https://accounts.larksuite.com/open-apis/authen/v1/authorize",
  tzOffsetMinutes: 480,   // dates are shown as Lark's Base shows them: Manila / Singapore time (UTC+8)
  // Pricing search's saved searches table, for the "Open in Lark" links (the service's SEARCHES_TABLE_ID).
  // The service writes it; the page never calls Lark for searches.
  searchesTable: "https://mineskiglobal.sg.larksuite.com/base/NP7TbjwHNaTyLOsWafelN9wNgEd?table=tblYUSBGnqwDp0PN",
};

// One Lark link per table, exactly as copied from the address bar. The table is read in
// full (never through a view). People need access to this Base in Lark to use Suppliers.
export const TABLES = {
  live: {
    procurement: "https://mineskiglobal.larksuite.com/base/NP7TbjwHNaTyLOsWafelN9wNgEd?table=tbl3ki9aAQsWCJuR",
    // The Universe (one row per project): only its CE link is read, for a CE line item's "Where it's from".
    // Optional: without it (or without access to it) a line shows its CE workbook's file name instead.
    universe: "https://mineskiglobal.larksuite.com/base/NP7TbjwHNaTyLOsWafelN9wNgEd?table=tblEmWYOXoAF70uf",
  },
  // A copy for trying things out. An empty link stops the page at start-up: it never falls back to live.
  test: { procurement: "", universe: "" },
};
// The Universe columns read (by name, exactly as in Lark): the project code and its CE in Google Sheets.
export const UNIVERSE = { code: "Project Code", ceSheet: "Internal CE (Sheet)" };

export const RULES = {
  exchangeRate: 57,            // PHP per 1 USD until someone sets their own in Settings
  currencies: ["PHP", "USD"],  // a blank currency counts as the first
  // Status filter choices, in the order the filter shows them. Spelled exactly as in Lark.
  statuses: ["Approved", "Under Review", "Recalled", "Rejected"],
  defaultStatuses: ["Approved"],
  // Results with about the same relevance are ordered by status, in this order.
  statusPriority: ["Approved", "Under Review", "Rejected", "Recalled"],
  recentCount: 20,             // cards in "Recent orders" (then a card that opens Browse all)
  linesPage: 2000,             // CE line items read per request (the service's most)
  chunk: 100,                  // results drawn at a time ("Show more")
  staleAfterMs: 30 * 60000,    // coming back to the tab after this long refreshes quietly
};

// Pricing search (js/price.js). Kept apart from RULES, whose staleAfterMs and chunk mean other things.
export const PRICE = {
  // How deep to search. The service picks the model for each (its GET / says which).
  // estimateMs: until this browser has timings of its own. cost: before measuring, except Quick.
  depths: [
    { id: "quick", label: "Quick", estimateMs: 40000, cost: "about US$0.05-0.15",
      hint: "A few searches; sellers' own pages opened so prices are checked. Good for common items." },
    { id: "standard", label: "Standard", estimateMs: 120000, cost: "about US$0.20-0.60",
      hint: "Wider searches and more pages, marketplaces included." },
    { id: "thorough", label: "Thorough", estimateMs: 240000, cost: "about US$1-3",
      hint: "The deepest search. For services and rare items." },
  ],
  defaultDepth: "quick",
  outliersFrom: 5,            // unusually high or low prices are set aside from this many listings up
  staleMonths: 12,            // offers older than this are marked old
  similarFrom: 0.75,          // how alike two names must be to warn that it was searched before (0-1)
  savedFreshMs: 60000,        // the saved searches list is read again after this long
};

/** The table links in force for this environment ("" for a test copy that isn't set up yet). */
export const tableLinks = (env = APP.env) => ({ ...(TABLES[env] || {}) });
