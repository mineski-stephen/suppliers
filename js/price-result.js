/*
 * A search: the price, the listings it's worked out from (with their photos), suppliers to
 * contact, Mineski's own past prices and the sources. Shown at #/s/<record_id> once it's in Saved
 * searches, or at #/r/<id> just after a run that couldn't be saved.
 *
 * Ticking a listing in or out recomputes the price at once (stats.js); for a saved search the
 * service saves it too, so everyone sees the same price. Each run of a search is a version, picked
 * by its date; "Update price" runs it again as a new one. A listing's details (match, condition,
 * date, VAT, notes, why it's left out) show in a peek on hover, keyboard focus or a tap of its
 * info button, so the table stays light. Everything from the report is set as text (h()), and links
 * only ever point at http(s) pages the research actually saw.
 */
import { $, h, ic, toast, copyText, popBadge, busy } from "./ui.js";
import { PRICE as RULES } from "./config.js";
import { analyse, confidence, reasonIn, canInclude, isOld, defaultIncluded } from "./stats.js";
import { money, usd, day, dayTime, pageDay, duration, plural, safeUrl, safeImage } from "./price-format.js";
import { attachPeek, hidePeek } from "./peek.js";

/** Units, compared loosely ("pcs" = "piece", "days" = "day"), as the service does (costings.js). */
const unitKey = (u) => {
  const s = String(u || "").toLowerCase().replace(/\s*\/\s*/g, " per ").replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim().replace(/^per /, "")
    .split(" ").map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w)).join(" ");
  return { pc: "piece", pcs: "piece", unit: "piece", ea: "piece", each: "piece" }[s] || s;
};
const sameUnit = (a, b) => unitKey(a) === unitKey(b);

const SELLER = { official_store: "Official store", retailer: "Retailer", marketplace_seller: "Marketplace seller", distributor: "Distributor",
  manufacturer: "Manufacturer", service_provider: "Service provider", rental: "Rental company", classified: "Classified ad", other: "Seller" };
const SUPPLIER = { manufacturer: "Manufacturer", distributor: "Distributor", retailer: "Retailer", service_provider: "Service provider",
  rental: "Rental company", marketplace_seller: "Marketplace seller", other: "Supplier" };
const STATUS = {
  checked: { label: "Seen on page", cls: "badge-ok", icon: "check", says: "The price was found on the listing's own page." },
  link: { label: "Link only", cls: "badge-info", icon: "link", says: "The page came up in the search, but its price couldn't be read there (marketplaces often block page readers). Open it to confirm." },
  unverified: { label: "Not found", cls: "badge-err", icon: "alert", says: "The research never saw this page, so it's left out and not linked." },
};
const MATCH = { exact: "Exact match", close: "Close match", substitute: "Different product" };
const AVAIL = { in_stock: "In stock", out_of_stock: "Out of stock", made_to_order: "Made to order", unknown: "" };
const CONDITION = { new: "New", used: "Used", refurbished: "Refurbished", not_applicable: "" };
const VAT = { included: "Included", excluded: "Excluded (12% added to compare)", not_stated: "Not stated" };
const CONF = { high: "badge-ok", medium: "badge-warn", low: "badge-err", none: "badge-muted" };
const DEPTH = { quick: "Quick", standard: "Standard", thorough: "Thorough" };
const MODEL = { "claude-opus-5-5": "Claude Opus 5.5", "claude-sonnet-5-5": "Claude Sonnet 5.5", "claude-haiku-5-5": "Claude Haiku 5.5" };
const SVG = "http://www.w3.org/2000/svg";
const svg = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); e.append(...kids); return e; };

/** A link to a page the research saw, or plain text. */
const link = (url, text, cls) => { const u = safeUrl(url); return u ? h("a", { href: u, target: "_blank", rel: "noopener noreferrer", class: cls || null }, text) : h("span", { class: cls || null }, text); };
const lower = (s) => (s ? `${s.charAt(0).toLowerCase()}${s.slice(1)}` : s);

/** A small picture frame: the listing's photo, or a drawn placeholder when there's none (or it won't load). */
function placeholder() {
  return svg("svg", { class: "thumb-ph", viewBox: "0 0 24 24", "aria-hidden": "true" },
    svg("rect", { x: 3, y: 4, width: 18, height: 16, rx: 3 }), svg("circle", { cx: 9, cy: 10, r: 2 }), svg("path", { d: "M4 18l5-5 4 4 3-3 4 4" }));
}
function thumb(src) {
  const box = h("span", { class: "thumb" });
  const u = safeImage(src);
  if (!u) { box.append(placeholder()); return box; }
  const img = h("img", { src: u, alt: "", loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" });
  img.addEventListener("error", () => { img.remove(); box.append(placeholder()); }, { once: true });
  box.append(img);
  return box;
}

/** The card a peek shows: an optional warning line, then label/value pairs, then notes. */
function peekCard({ why, rows = [], notes = "" }) {
  const kept = rows.filter(([, v]) => v);
  return [
    why ? h("p", { class: "peek-why" }, why) : null,
    kept.length ? h("dl", { class: "peek-kv" }, kept.flatMap(([k, v]) => [h("dt", null, k), h("dd", null, v)])) : null,
    notes ? h("p", { class: "peek-notes" }, notes) : null,
  ];
}
const infoButton = (label) => h("button", { type: "button", class: "peek-btn", "aria-label": label }, ic("info"));

export function createResult(ctx) {
  const main = $("#resultMain");
  let R = null;
  let saveTimer = 0;

  function recompute() {
    R.st = analyse(R.report.listings, R.included, { outliersFrom: RULES.outliersFrom });
    R.conf = confidence(R.st, { months: RULES.staleMonths });
  }

  // ---- the header: what, when, which version, saved or not ----------------------------------------
  function paintHead() {
    const { report, record } = R;
    const req = report.request || {};
    $("#resultTitle").textContent = report.interpreted || req.name;
    const when = record && record.created_at ? record.created_at : report.created_at;
    const by = record && record.by && record.by.name ? `by ${record.by.name}` : "";
    $("#resultMeta").textContent = [report.interpreted && report.interpreted !== req.name ? `Asked for “${req.name}”` : "", req.details,
      `Searched ${dayTime(when)}`, by, DEPTH[req.depth] ? `${DEPTH[req.depth]} search` : ""].filter(Boolean).join(" · ");
    $("#resultBack").href = record ? "#/price/saved" : "#/price";
    $("#resultBackLabel").textContent = record ? "Saved searches" : "New search";

    const versions = R.versions || [];
    const sel = $("#versionSel");
    $("#versionField").hidden = versions.length < 2;
    if (versions.length > 1) {
      sel.replaceChildren(...versions.map((v, i) => h("option", { value: v.record_id },
        `${dayTime(v.created_at)}${i === 0 ? " (latest)" : ""} · ${v.typical !== null && v.typical !== undefined ? money(v.typical) : "no price"}${v.by && v.by.name ? ` · ${v.by.name}` : ""}`)));
      sel.value = record ? record.record_id : versions[0].record_id;
    }
    $("#updateBtn").hidden = !R.canUpdate;
    paintSave();
  }

  function paintSave() {
    const box = $("#saveState");
    const latest = (R.versions || [])[0];
    const older = R.record && latest && latest.record_id !== R.record.record_id;
    const parts = [];
    if (R.state === "saving") parts.push(h("span", { class: "spinner", "aria-hidden": "true" }), h("span", null, "Saving to Saved searches…"));
    else if (R.state === "saved") parts.push(ic("check"), h("span", null, older ? `An older version: the latest is from ${dayTime(latest.created_at)}.` : "In Saved searches, for everyone."));
    else if (R.state === "unsaved") {
      parts.push(ic("alert"), h("span", null, R.saveError ? R.saveError.message : "Not saved."));
      if (R.canSaveAgain) {
        const again = h("button", { type: "button", class: "btn btn-sm" }, h("span", { class: "label" }, "Save again"));
        again.addEventListener("click", async () => {
          busy(again, true, "Saving…");
          try { await ctx.saveAgain(R.report); } catch (e) { busy(again, false); toast(e.userMessage || e.message, { type: "error" }); }
        });
        parts.push(again);
      }
    }
    if (older) parts.push(h("a", { href: `#/price/s/${encodeURIComponent(latest.record_id)}`, class: "linkish" }, "See the latest"));
    box.className = `save-state${R.state === "unsaved" ? " is-warn" : R.state === "saved" ? " is-ok" : ""}`;
    box.replaceChildren(...parts);
    box.hidden = !parts.length;
  }

  // ---- the price -----------------------------------------------------------------------------
  function priceCard() {
    const { report, st, conf } = R;
    const cur = report.currency;
    const card = h("section", { class: "card card-pad price-card", "aria-labelledby": "priceHead" });
    if (!st.n) {
      card.append(h("div", { class: "empty small" },
        h("div", { class: "empty-art" }, ic("search")),
        h("h2", { id: "priceHead" }, "No price to show yet"),
        h("p", null, report.listings.length
          ? "None of the listings can be compared as they are. Tick one in below, or update it with a deeper search or a more common name."
          : "The research didn't find any prices. Try Thorough, a more common name, or fewer details.")));
    } else {
      const tile = (label, value, sub) => h("div", { class: "stat-tile" }, h("span", { class: "stat-label" }, label),
        h("span", { class: "stat-value num" }, value), sub ? h("span", { class: "stat-sub" }, sub) : null);
      card.append(
        h("div", { class: "price-hero" },
          h("div", { class: "price-main" },
            h("p", { class: "subhead", id: "priceHead" }, `Typical price per ${report.unit}`),
            h("p", { class: "price-big num" }, money(st.median, cur)),
            h("p", { class: "price-why" }, h("span", { class: `badge ${CONF[conf.level]}` }, conf.label), " ", conf.reason)),
          h("div", { class: "stat-tiles" },
            tile("Lowest", money(st.min, cur)),
            tile("Middle half", `${money(st.q1, cur)} – ${money(st.q3, "")}`),
            tile("Highest", money(st.max, cur)),
            tile("Counted", String(st.n), `of ${plural(report.listings.length, "listing")}`))),
        strip());
    }
    if (report.summary) card.append(h("div", { class: "price-summary" }, h("h3", { class: "mini-head" }, "What the market looks like"), h("p", null, report.summary)));
    const warnings = report.warnings || [], assumptions = report.assumptions || [];
    const list = (title, icon, items, cls) => h("div", { class: `price-list ${cls}` }, h("h3", { class: "mini-head" }, ic(icon), title),
      h("ul", null, items.map((t) => h("li", null, t))));
    if (warnings.length || assumptions.length) {
      card.append(h("div", { class: "price-lists" },
        warnings.length ? list("Worth checking", "alert", warnings.map((w) => w.text), "is-warn") : null,
        assumptions.length ? list("What was assumed", "info", assumptions, "is-plain") : null));
    }
    return card;
  }

  /** Each counted price as a dot on a line, scaled to the prices kept; the middle half shaded, the
   *  typical price marked. Unusual prices set aside sit at the ends, dashed, so they don't squash the rest. */
  function strip() {
    const { st, report } = R;
    const W = 640, H = 70, pad = 16, edge = 34;
    const all = report.listings.filter((l) => R.included.has(l.id) && l.comparable_price > 0);
    const lo = st.min, hi = st.max, span = hi - lo || 1;
    const inner = (v) => (span === 1 && hi === lo ? W / 2 : edge + ((v - lo) / span) * (W - edge * 2));
    const x = (v) => (v < lo ? pad : v > hi ? W - pad : inner(v)).toFixed(1);
    const g = svg("svg", { class: "strip", viewBox: `0 0 ${W} ${H}`, role: "img",
      "aria-label": `Prices kept from ${money(lo, report.currency)} to ${money(hi, report.currency)}; typical ${money(st.median, report.currency)}` });
    g.append(svg("rect", { class: "strip-band", x: x(st.q1), y: 14, width: Math.max(3, x(st.q3) - x(st.q1)), height: 28, rx: 6 }));
    g.append(svg("line", { class: "strip-axis", x1: pad, x2: W - pad, y1: 28, y2: 28 }));
    all.forEach((l, i) => {
      const out = st.outliers.has(l.id);
      g.append(svg("circle", { class: `strip-dot${out ? " is-out" : ""}${l.verification.status === "checked" ? " is-checked" : ""}`,
        cx: x(l.comparable_price), cy: 28 + ((i % 3) - 1) * 6, r: 6 }, svg("title", {}, `${l.seller || l.host}: ${money(l.comparable_price, report.currency)}${out ? " (set aside)" : ""}`)));
    });
    g.append(svg("line", { class: "strip-mid", x1: x(st.median), x2: x(st.median), y1: 8, y2: 48 }));
    g.append(svg("text", { class: "strip-label", x: pad, y: 66 }, money(lo, report.currency)));
    g.append(svg("text", { class: "strip-label", x: W - pad, y: 66, "text-anchor": "end" }, money(hi, report.currency)));
    const aside = st.outliers.size;
    const key = (cls, text) => h("span", { class: "strip-key" }, h("span", { class: `key ${cls}`, "aria-hidden": "true" }), text);
    return h("figure", { class: "strip-wrap" }, g,
      h("figcaption", { class: "strip-legend" }, key("key-dot is-checked", "Seen on its page"), key("key-dot", "Link only"),
        key("key-band", "Middle half"), key("key-line", "Typical price"), aside ? key("key-dot is-out", `Set aside (${aside})`) : null));
  }

  // ---- listings ------------------------------------------------------------------------------
  /** Why a listing isn't counted now ("" when it is). */
  function whyOut(l) {
    if (!R.included.has(l.id)) return reasonIn(R.report, l, { months: RULES.staleMonths }) || "Unticked";
    if (R.st.outliers && R.st.outliers.has(l.id)) return l.comparable_price > R.st.median ? "Unusually high, set aside" : "Unusually low, set aside";
    return "";
  }

  function listingPeek(l) {
    const cur = R.report.currency;
    const old = isOld(l.page_date, { months: RULES.staleMonths });
    const why = whyOut(l);
    return peekCard({
      why: why ? `Not counted: ${lower(why)}.` : "",
      rows: [
        ["Match", MATCH[l.match]],
        ["Seller", [SELLER[l.seller_type], l.host].filter(Boolean).join(" · ")],
        ["Condition", CONDITION[l.condition]],
        ["Availability", AVAIL[l.availability]],
        ["Dated", l.page_date ? `${pageDay(l.page_date)}${old ? " (over a year ago)" : ""}` : ""],
        ["Priced", l.price_basis],
        ["Was", l.regular_price > l.price ? money(l.regular_price, l.currency) : ""],
        ["VAT", VAT[l.vat]],
        ["Per unit", l.comparable_price > 0 ? money(l.comparable_price, cur) : "Can't be compared per unit"],
        ["Check", (STATUS[l.verification.status] || STATUS.link).says],
      ],
      notes: l.notes,
    });
  }

  function listingsCard() {
    const { report } = R;
    const cur = report.currency;
    // Listings that can count first, cheapest first; the rest (another currency, not in the results) after.
    const rank = (l) => (canInclude(l, cur) ? 0 : 1);
    const price = (l) => (l.comparable_price > 0 ? l.comparable_price : Infinity);
    const sorted = [...report.listings].sort((a, b) => rank(a) - rank(b) || price(a) - price(b));
    const checkedN = report.listings.filter((l) => l.verification.status === "checked").length;
    R.rows = new Map();
    const body = h("tbody");
    for (const l of sorted) {
      const st = STATUS[l.verification.status] || STATUS.link;
      const name = l.seller || l.host || "this listing";
      const box = h("input", { type: "checkbox", "aria-label": `Count ${name} at ${l.price_text || money(l.price, l.currency)} in the price` });
      box.checked = R.included.has(l.id);
      box.disabled = !canInclude(l, cur);
      box.addEventListener("change", () => toggle(l.id, box.checked));
      const info = infoButton(`Details about ${name}'s listing`);
      const product = h("td", { class: "prod", "data-label": "Product" },
        h("div", { class: "prod-line" },
          l.verification.status === "unverified" ? h("span", { class: "strong" }, l.title || "Listing") : link(l.url, l.title || l.host || "Listing", "strong"),
          info));
      attachPeek(info, info, () => listingPeek(l));
      const tr = h("tr", { "data-id": l.id },
        h("td", { class: "pick" }, box),
        h("td", { class: "photo", "aria-hidden": "true" }, thumb(l.image)),
        product,
        h("td", { "data-label": "Seller" }, l.seller || l.host || "-"),
        h("td", { class: "num", "data-label": "Price" }, h("span", { class: "strong" }, l.price_text || money(l.price, l.currency))),
        h("td", { class: "num", "data-label": `Per ${report.unit}` }, l.comparable_price > 0 ? money(l.comparable_price, cur) : "-"),
        h("td", { "data-label": "Check" }, h("span", { class: `badge ${st.cls}`, title: st.says }, ic(st.icon), st.label)));
      body.append(tr);
      R.rows.set(l.id, { tr, box, l });
    }
    paintRows();
    const head = h("div", { class: "card-head" }, h("h2", { id: "listHead" }, "Listings"),
      h("p", { class: "hint" }, report.listings.length
        ? `${plural(report.listings.length, "listing")}, ${checkedN} with the price seen on the page. Untick any that don't fit; point at a row's info button for its details.`
        : "No listings with a price turned up."));
    if (!report.listings.length) return h("section", { class: "card card-pad stack", "aria-labelledby": "listHead" }, head);
    return h("section", { class: "card card-pad stack", "aria-labelledby": "listHead" }, head,
      h("div", { class: "tbl-wrap" }, h("table", { class: "tbl listings" },
        h("thead", null, h("tr", null, h("th", { scope: "col" }, h("span", { class: "sr-only" }, "Counted")), h("th", { scope: "col" }, h("span", { class: "sr-only" }, "Photo")),
          h("th", { scope: "col" }, "Product"), h("th", { scope: "col" }, "Seller"), h("th", { scope: "col", class: "num" }, "Price"),
          h("th", { scope: "col", class: "num" }, `Per ${report.unit}`), h("th", { scope: "col" }, "Check"))), body)));
  }

  function paintRows() {
    for (const [id, row] of R.rows) {
      const out = !!whyOut(row.l);
      row.tr.classList.toggle("is-out", out);
      row.box.checked = R.included.has(id);
    }
  }

  function toggle(id, on) {
    if (on) R.included.add(id); else R.included.delete(id);
    recompute();
    main.querySelector(".price-card").replaceWith(priceCard());
    paintRows();
    hidePeek();
    R.report = { ...R.report, price: { ...(R.report.price || {}), included: [...R.included] } };
    // A saved search keeps the change for everyone: sent a moment after the last tick.
    if (R.record) {
      clearTimeout(saveTimer);
      const recordId = R.record.record_id, included = [...R.included];
      saveTimer = setTimeout(() => ctx.saveIncluded(recordId, included), 1200);
    }
  }

  // ---- suppliers -----------------------------------------------------------------------------
  function suppliersCard() {
    const { report } = R;
    const list = report.suppliers || [];
    const copy = h("button", { type: "button", class: "btn btn-sm has-badge" }, ic("copy"), " ", h("span", { class: "label" }, "Copy as table"));
    copy.addEventListener("click", async () => {
      const rows = [["Supplier", "Type", "City", "Offers", "Phone", "Email", "Website", "Contact checked", "Source"],
        ...list.map((s) => [s.name, SUPPLIER[s.type] || "", s.city, s.offers, s.phone, s.email, s.website,
          s.contact.status === "checked" ? "Seen on their site" : s.contact.status === "none" ? "" : "Not confirmed", s.source_url])];
      const ok = await copyText(rows.map((r) => r.map((c) => String(c || "").replace(/[\t\r\n]+/g, " ")).join("\t")).join("\n"));
      if (ok) popBadge(copy, "Copied"); else toast("Couldn't copy. Select the list and copy it by hand.", { type: "error" });
    });
    return h("section", { class: "card card-pad stack", "aria-labelledby": "supHead" },
      h("div", { class: "card-head" }, h("h2", { id: "supHead" }, "Suppliers to contact"), list.length ? copy : null),
      list.length ? h("ul", { class: "suppliers" }, list.map((s) => h("li", null,
        h("div", { class: "sup-top" }, s.website ? link(s.website, s.name, "strong") : h("span", { class: "strong" }, s.name),
          h("span", { class: "dim small" }, [SUPPLIER[s.type], s.city].filter(Boolean).join(" · "))),
        s.offers ? h("p", { class: "small" }, s.offers) : null,
        (s.phone || s.email) ? h("p", { class: "small sup-contact" },
          s.phone ? h("span", null, ic("chat"), " ", s.phone) : null,
          s.email ? h("span", null, ic("send"), " ", s.email) : null,
          h("span", { class: `badge ${s.contact.status === "checked" ? "badge-ok" : "badge-muted"}` }, s.contact.status === "checked" ? "Seen on their site" : "Not confirmed")) : null,
        s.source_url ? h("p", { class: "dim small" }, "From ", link(s.source_url, safeUrl(s.source_url) ? new URL(s.source_url).hostname.replace(/^www\./, "") : "the source")) : null)))
        : h("p", { class: "hint" }, "No suppliers turned up for this one."),
      list.length ? h("p", { class: "hint" }, "Contact details come from the suppliers' own pages where marked. Check them before you call or email.") : null);
  }

  // ---- sources and the run -------------------------------------------------------------------
  function sourcesCard() {
    const { report } = R;
    const m = report.meta;
    const run = [MODEL[m.model] || m.model, m.fallback ? `(answered by ${m.models_used.join(", ")})` : "", DEPTH[m.depth] || m.depth,
      duration(m.duration_ms), plural(m.usage.web_search_requests, "search", "searches"), `${plural(m.usage.web_fetch_requests, "page")} read`,
      m.priced ? usd(m.cost_usd.total) : "cost unknown"].filter(Boolean).join(" · ");
    const pages = report.sources.pages || [];
    return h("details", { class: "card card-pad disclosure sources" },
      h("summary", { class: "subhead" }, `Sources: ${plural(report.sources.queries.length, "search", "searches")}, ${plural(pages.length, "page")}`),
      h("p", { class: "hint run-line" }, `Researched with ${run}.`),
      report.sources.queries.length ? h("div", { class: "stack-sm" }, h("h3", { class: "mini-head" }, "Searches"),
        h("ul", { class: "query-list" }, report.sources.queries.map((q) => h("li", null, q.query || "(no query)", q.error ? h("span", { class: "dim" }, ` (failed: ${q.error})`) : h("span", { class: "dim" }, ` · ${plural(q.results, "result")}`))))) : null,
      pages.length ? h("div", { class: "stack-sm" }, h("h3", { class: "mini-head" }, "Pages"),
        h("ol", { class: "source-list" }, pages.map((p) => h("li", null, link(p.url, p.title || p.host),
          h("span", { class: "dim small" }, ` ${[p.host, p.fetched ? `opened ${day(p.retrieved_at)}` : "from a search", p.page_age ? `dated ${p.page_age}` : "", p.error ? "couldn't be opened" : ""].filter(Boolean).join(" · ")}`))))) : null);
  }

  /** What Mineski paid (approved purchase requests) and budgeted (CEs) for the same thing. */
  function costingsCard() {
    const c = R.report.costings;
    if (!c) return null;
    const head = h("div", { class: "card-head" }, h("h2", { id: "pastHead" }, "Past costings"));
    const section = (...kids) => h("section", { class: "card card-pad stack", "aria-labelledby": "pastHead" }, head, ...kids);
    if (!c.available) return section(h("p", { class: "hint" }, `Not shown: ${c.reason}`));
    const pos = c.pos || [];
    const terms = (c.terms || []).map((t) => `“${t}”`).join(" and ") || "this";
    if (!c.lines.length && !pos.length) return section(h("p", { class: "hint" }, `No approved purchase request or past CE line mentions ${terms}.`));
    const th = (t, i) => h("th", { scope: "col", class: i > 1 ? "num" : null }, t);
    const parts = [];
    const nameCell = (label, text, peek) => {
      const info = infoButton(`Details about ${text}`);
      const td = h("td", { class: "prod", "data-label": label }, h("div", { class: "prod-line" }, h("span", { class: "strong" }, text), info));
      attachPeek(info, info, peek);
      return td;
    };
    if (pos.length) {
      const shown = pos.slice(0, 10);
      const paid = pos.filter((p) => p.currency === "PHP" && !p.mismatch).map((p) => p.unit_price).sort((a, b) => a - b);
      const rentals = pos.filter((p) => p.mismatch === "rental").length;
      const mid = paid.length ? paid[Math.floor((paid.length - 1) / 2)] : null;
      parts.push(h("h3", { class: "mini-head" }, "Paid on approved purchase requests"),
        h("p", { class: "hint" }, `${plural(pos.length, "line")}${mid !== null ? `; middle unit price ${money(mid, "PHP")}` : ""}${rentals ? `; ${rentals === pos.length ? "all" : rentals} rental${rentals === 1 ? "" : "s"}, not counted in the middle price` : ""}${pos.length > shown.length ? `; the newest ${shown.length} shown` : ""}. Purchase requests don't record the unit.`),
        h("div", { class: "tbl-wrap" }, h("table", { class: "tbl past" },
          h("thead", null, h("tr", null, ["Item", "Supplier", "Qty", "Unit price"].map(th))),
          h("tbody", null, shown.map((p) => h("tr", { class: p.mismatch ? "is-out" : null },
            nameCell("Item", p.item || "Purchase request", () => peekCard({
              why: p.mismatch === "rental" ? "Not counted: a rental, not a purchase." : p.mismatch === "purchase" ? "Not counted: a purchase, not a rental." : "",
              rows: [["Request", p.request_no], ["Project", [p.project_code, p.project_name].filter(Boolean).join(" ")], ["Approved", p.date ? pageDay(p.date) : ""],
                ["Rental", p.rental ? "Yes" : ""], ["Lot", p.lot], ["Line total", p.total ? money(p.total, p.currency) : ""]] })),
            h("td", { "data-label": "Supplier" }, p.supplier || "-"),
            h("td", { class: "num", "data-label": "Qty" }, p.quantity ? String(p.quantity) : "-"),
            h("td", { class: "num", "data-label": "Unit price" }, money(p.unit_price, p.currency))))))));
    } else if (c.pos_available === false && c.pos_reason) {
      parts.push(h("p", { class: "hint" }, `Purchase requests not shown: ${c.pos_reason}`));
    }
    if (c.lines.length) {
      const lines = c.lines.slice(0, 12);
      const unitCosts = c.lines.filter((l) => !l.mismatch && sameUnit(l.per, R.report.unit) && l.unit_cost > 0).map((l) => l.unit_cost).sort((a, b) => a - b);
      const mid = unitCosts.length ? unitCosts[Math.floor((unitCosts.length - 1) / 2)] : null;
      parts.push(h("h3", { class: "mini-head" }, "Budgeted on past CEs"),
        h("p", { class: "hint" }, `${plural(c.lines.length, "line")}${mid !== null ? `; middle budgeted cost per ${R.report.unit} ${money(mid, "PHP")}` : ""}${c.lines.length > lines.length ? `; the newest ${lines.length} shown` : ""}.`),
        h("div", { class: "tbl-wrap" }, h("table", { class: "tbl past" },
          h("thead", null, h("tr", null, ["Line", "Qty", "Unit cost", "Client price", "Paid (PO)"].map(th))),
          h("tbody", null, lines.map((l) => h("tr", { class: l.mismatch ? "is-out" : null },
            nameCell("Line", l.particular || l.item || "CE line", () => peekCard({
              why: l.mismatch === "rental" ? "Not compared: a rental, not a purchase." : l.mismatch === "purchase" ? "Not compared: a purchase, not a rental." : "",
              rows: [["Project", [l.project_code, l.project_name].filter(Boolean).join(" ")], ["Client", l.client], ["Dated", l.date ? pageDay(l.date) : ""],
                ["Markup", l.markup !== null && l.markup !== undefined ? `${Math.round(l.markup * 100)}%` : ""], ["Version", l.final ? "" : "Not the final version"],
                ["Rental", l.rental ? "Yes" : ""]] })),
            h("td", { "data-label": "Qty" }, `${l.qty} × ${l.frq || 1} ${l.per || ""}`.trim()),
            h("td", { class: "num", "data-label": "Unit cost" }, l.unit_cost !== null ? money(l.unit_cost, "PHP") : "-"),
            h("td", { class: "num", "data-label": "Client price" }, l.client_unit !== null ? money(l.client_unit, "PHP") : "-"),
            h("td", { class: "num", "data-label": "Paid (PO)" }, l.actual_unit !== null ? money(l.actual_unit, "PHP") : "-")))))));
    } else if (c.ce_available === false && c.ce_reason) {
      parts.push(h("p", { class: "hint" }, `CE lines not shown: ${c.ce_reason}`));
    }
    return section(...parts, h("p", { class: "hint" }, "Internal figures: don't share them with clients. The research was given them as reference, without client names."));
  }

  return {
    /** Show a search: { report, record (null when not saved), versions, state: saving | saved | unsaved,
     *  saveError, canUpdate, canSaveAgain }. */
    show(entry) {
      clearTimeout(saveTimer);
      hidePeek();
      const report = entry.report;
      const valid = new Set(report.listings.map((l) => l.id));
      const kept = report.price && Array.isArray(report.price.included) ? report.price.included : defaultIncluded(report);
      R = { ...entry, report, included: new Set(kept.filter((id) => valid.has(id))) };
      recompute();
      paintHead();
      main.replaceChildren(...[priceCard(), listingsCard(), suppliersCard(), costingsCard(), sourcesCard()].filter(Boolean));
      document.title = `${report.interpreted || report.request.name} · Price check`;
    },
    /** The search was saved (or failed to): repaint the header only. */
    saved({ record = null, versions = null, state, saveError = null, canSaveAgain = R && R.canSaveAgain, canUpdate = R && R.canUpdate }) {
      if (!R) return;
      Object.assign(R, { record: record || R.record, versions: versions || R.versions, state, saveError, canSaveAgain, canUpdate });
      paintHead();
    },
    current: () => R,
  };
}
