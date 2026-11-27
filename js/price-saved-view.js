/*
 * Saved searches (#/saved): every search anyone ran, from the shared Lark table, one row per
 * search with its latest price and how many versions it has. Opening one costs nothing; "Update"
 * runs it again as a new version (ctx.update). A filter narrows the list by name.
 */
import { $, h, ic } from "./ui.js";
import { money, day, plural } from "./price-format.js";
import * as saved from "./saved.js";
import { words } from "./similar.js";

export function createSavedView(ctx) {
  const body = $("#savedBody"), filter = $("#savedFilter"), refresh = $("#savedRefresh");
  let all = [];

  const matches = (g, q) => {
    if (!q.size) return true;
    const w = words(`${g.latest.item} ${g.latest.details}`);
    return [...q.keys()].every((t) => [...w.keys()].some((x) => x.startsWith(t)));
  };

  function paint() {
    const q = words(filter.value);
    const shown = all.filter((g) => matches(g, q));
    if (!all.length) {
      body.replaceChildren(h("div", { class: "empty" }, h("div", { class: "empty-art" }, ic("search")),
        h("h2", null, "No saved searches yet"), h("p", null, "Every search is saved here for everyone, with its price. Run one to start the list."),
        h("a", { class: "btn btn-primary", href: "#/price" }, "New search")));
      return;
    }
    if (!shown.length) { body.replaceChildren(h("p", { class: "hint" }, `Nothing saved matches “${filter.value.trim()}”.`)); return; }
    const rows = shown.map((g) => {
      const v = g.latest;
      const update = h("button", { type: "button", class: "btn btn-sm" }, ic("refresh"), " ", h("span", { class: "label" }, "Update"));
      update.addEventListener("click", () => ctx.update(v));
      return h("tr", null,
        h("td", { "data-label": "Search" }, h("a", { class: "strong", href: `#/price/s/${encodeURIComponent(v.record_id)}` }, v.item),
          v.details ? h("p", { class: "dim small clamp" }, v.details) : null),
        h("td", { class: "num", "data-label": "Typical price" }, v.typical !== null ? h("span", { class: "strong" }, money(v.typical)) : h("span", { class: "dim" }, "No price"),
          v.unit && v.typical !== null ? h("p", { class: "dim small" }, `per ${v.unit}`) : null),
        h("td", { "data-label": "Last searched" }, day(v.created_at), h("p", { class: "dim small" }, [v.by && v.by.name, g.versions.length > 1 ? plural(g.versions.length, "version") : ""].filter(Boolean).join(" · "))),
        h("td", { class: "act" }, update));
    });
    body.replaceChildren(
      h("p", { class: "hint" }, `${plural(shown.length, "search", "searches")}${shown.length < all.length ? ` of ${all.length}` : ""}, newest first.`),
      h("div", { class: "tbl-wrap" }, h("table", { class: "tbl saved-tbl" },
        h("thead", null, h("tr", null, h("th", { scope: "col" }, "Search"), h("th", { scope: "col", class: "num" }, "Typical price"),
          h("th", { scope: "col" }, "Last searched"), h("th", { scope: "col" }, h("span", { class: "sr-only" }, "Update")))),
        h("tbody", null, rows))));
  }

  async function render({ fresh = false } = {}) {
    if (!saved.available()) {
      body.replaceChildren(h("div", { class: "callout callout-warn" }, ic("alert"),
        h("div", null, h("p", null, "Saved searches aren't available from this service right now."),
          h("p", { class: "hint" }, "They need the Lark login on the price research service, and version 0.7.0 or later."))));
      return;
    }
    if (!saved.cached()) body.replaceChildren(h("div", { class: "loading-row" }, h("span", { class: "spinner", "aria-hidden": "true" }), "Loading the saved searches…"));
    else { all = saved.groups(); paint(); }
    try {
      await saved.list({ fresh });
      all = saved.groups();
      paint();
    } catch (e) {
      if (/^login_(required|expired|invalid)$/.test(e.code || "")) { ctx.loginEnded("Your Lark login has ended. Log in again to see the saved searches."); return; }
      if (!saved.cached()) body.replaceChildren(h("div", { class: "callout callout-err" }, ic("alert"), h("div", null, h("p", null, e.userMessage || "The saved searches couldn't be loaded. Try again."))));
    }
  }

  filter.addEventListener("input", paint);
  refresh.addEventListener("click", () => render({ fresh: true }));
  return { render, count: () => all.length };
}
