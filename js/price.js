/*
 * Pricing search: today's market price of an item in the Philippines, from the price research
 * service (tech/anthropic-price-service). Moved here from the Price check demo (tech/price-check).
 * app.js routes to it and gives it the login; this module owns the four price views.
 *
 *   #/price            the form (or the working screen while a search runs)
 *   #/price/saved      Saved searches: every search anyone ran (the shared Lark table)
 *   #/price/s/<record> one saved search (one version of it), with Update price
 *   #/price/r/<id>     a search this tab ran that couldn't be saved (kept until the page reloads)
 *
 * Every price route sits behind Suppliers' login gate (app.js). A search is one POST to the
 * service. It is never resent by itself (each run costs money): a failure says so and offers Try
 * again. Before a new search, the saved searches are checked for one like it, and the person
 * chooses to open it, update it, or search anyway. The result shows as soon as the report arrives;
 * the service saves it meanwhile, for everyone.
 *
 * ctx: { active() (a price view is the page's view), checkLogin() }
 */
import { $, $$, h, ic, toast, confirmSheet, busy } from "./ui.js";
import { PRICE as RULES, LARK } from "./config.js";
import { priceService, research, describePrice } from "./net.js";
import { PRICE_LOGIN_CODES } from "./errors.js";
import * as auth from "./auth.js";
import { recordTiming, estimate, saveDraft } from "./local.js";
import { usd, money, day, plural } from "./price-format.js";
import { createForm } from "./price-form.js";
import { createWorking } from "./price-working.js";
import { createResult } from "./price-result.js";
import { createSavedView } from "./price-saved-view.js";
import { findSimilar } from "./similar.js";
import * as saved from "./saved.js";

const TITLES = { "price-form": "Pricing search", "price-working": "Searching", "price-saved": "Saved searches", "price-loading": "Opening" };
// Said before every paid search (Research price, Update price).
const CREDITS_NOTE = "This search uses up the company's Anthropic credits. If the company runs out of credits, the search may stop before it finishes. Do you want to continue?";
const isLoginCode =(e) => !!(e && PRICE_LOGIN_CODES.includes(e.code || ""));

export function createPrice(app) {
  // memory: searches this tab ran, by report id ({ report, record, saveError }), so #/price/r/<id> works
  const S = { sub: "price-form", run: null, memory: new Map(), opening: 0 };
  const canSave = () => saved.available() && (!!auth.currentToken() || !!window.MINESKI_PREVIEW);

  function show(sub) {
    if (S.sub !== sub) window.scrollTo(0, 0);
    S.sub = sub;
    if (!app.active()) return;
    for (const sec of $$('.view[data-view^="price-"]')) sec.classList.toggle("active", sec.dataset.view === sub);
    document.title = `${title()} · Suppliers`;
  }
  function title() {
    if (S.sub === "price-result") { const r = result.current(); return r ? r.report.interpreted || r.report.request.name : "Pricing search"; }
    return TITLES[S.sub] || "Pricing search";
  }

  /** The service said the login is no good: net.js has already ended it everywhere (auth.end). */
  function loginEnded() { app.checkLogin(); }

  // ---- the views ---------------------------------------------------------------------------
  const ctx = {
    run: (input) => newSearch(input),
    busy: () => !!S.run,
    update: (record) => updateSearch(record),
    saveIncluded: (recordId, included) => saveIncluded(recordId, included),
    saveAgain: (report) => saveAgain(report),
    loginEnded: () => loginEnded(),
    loggedIn: () => !!auth.currentToken(),
  };
  const form = createForm(ctx);
  const working = createWorking();
  const result = createResult(ctx);
  const savedView = createSavedView(ctx);

  /** Resolves within `ms`, or rejects (for the duplicate check: it never holds a search up long). */
  const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("slow")), ms))]);

  /** Is something like this saved already? Resolves true (search), false (don't), or the request
   *  to run instead (update that saved search). */
  async function checkSimilar(input) {
    if (!canSave()) return true;
    let list;
    try { list = await within(saved.list(), 8000); } catch (_) { return true; }   // can't check: carry on
    const matches = findSimilar(input.name, saved.groups(list), { min: RULES.similarFrom });
    if (!matches.length) return true;
    let choice = null;
    const body = h("div", { class: "similar" });
    const close = (c) => { choice = c; const d = body.closest("dialog"); if (d) d.close(); };
    for (const { group } of matches) {
      const v = group.latest;
      const open = h("a", { class: "btn btn-sm btn-ghost", href: `#/price/s/${encodeURIComponent(v.record_id)}` }, "Open");
      open.addEventListener("click", () => close("open"));
      const upd = h("button", { type: "button", class: "btn btn-sm" }, ic("refresh"), " ", h("span", { class: "label" }, "Update this one"));
      upd.addEventListener("click", () => close({ ...input, name: v.item, details: v.details, search_id: v.search_id }));
      body.append(h("div", { class: "similar-item" },
        h("div", { class: "similar-text" },
          h("b", null, v.item),
          v.details ? h("span", { class: "dim small clamp" }, v.details) : null,
          h("span", { class: "small" }, [v.typical !== null ? `${money(v.typical)}${v.unit ? ` per ${v.unit}` : ""}` : "No price",
            `searched ${day(v.created_at)}`, v.by && v.by.name ? `by ${v.by.name}` : "", group.versions.length > 1 ? plural(group.versions.length, "version") : ""].filter(Boolean).join(" · "))),
        h("div", { class: "similar-actions" }, open, upd)));
    }
    const one = matches.length === 1;
    const go = await confirmSheet({ title: "Searched before", icon: "search", body, confirm: "Search anyway",
      sub: `${one ? "A search like this is" : "Searches like this are"} already saved. Open ${one ? "it" : "one"} to see the price at no cost, update ${one ? "it" : "one"} with today's prices, or search anyway as a new one.` });
    if (go) return true;
    return choice && typeof choice === "object" ? choice : false;
  }

  /** The form's Research price: say it spends the company's credits and ask to continue, then check
   *  for a similar saved search. */
  async function newSearch(input) {
    if (S.run) return;
    const yes = await confirmSheet({ title: "Use Anthropic credits?", icon: "alert", confirm: "Continue",
      sub: CREDITS_NOTE });
    if (!yes) return;
    const btn = $("#goBtn");
    busy(btn, true, "Checking saved searches…");
    let go;
    try { go = await checkSimilar(input); } finally { busy(btn, false); form.paint(); }
    if (!go) return;
    form.clear();   // accepted: the form is ready for the next item (a failed run puts the request back)
    run(go === true ? input : go);
  }

  /** Update price: run a saved search again as a new version, at the depth chosen. */
  async function updateSearch(record) {
    if (S.run) { toast("A search is already running. Wait for it to finish first.", { type: "info" }); return; }
    const sel = h("select", { "aria-label": "Depth" }, RULES.depths.map((d) => h("option", { value: d.id }, `${d.label}: ${d.cost}`)));
    sel.value = RULES.depths.some((d) => d.id === record.depth) ? record.depth : RULES.defaultDepth;
    const body = h("div", { class: "stack" },
      h("p", null, `“${record.item}”${record.details ? ` (${record.details})` : ""} was last searched ${day(record.created_at)}${record.typical !== null && record.typical !== undefined ? `, at ${money(record.typical)}${record.unit ? ` per ${record.unit}` : ""}` : ""}.`),
      h("label", { class: "field" }, h("span", null, "Depth"), sel),
      h("p", { class: "hint" }, "The new search is saved as its latest version, for everyone. The older versions stay."),
      h("p", { class: "hint" }, CREDITS_NOTE));
    const ok = await confirmSheet({ title: "Update the price?", icon: "refresh", body, confirm: "Update price" });
    if (ok) run({ name: record.item, details: record.details || "", depth: sel.value, search_id: record.search_id });
  }

  /** Show a report as soon as it arrives (the save finishes meanwhile). */
  function showFresh(report) {
    S.memory.set(report.id, { report, record: null, saveError: null });
    S.run.shown = report.id;
    if (app.active()) location.hash = `#/price/r/${encodeURIComponent(report.id)}`;
    show("price-result");
    result.show({ report, record: null, versions: [], state: canSave() ? "saving" : "unsaved",
      saveError: canSave() ? null : { message: "Not saved: saved searches need the Lark login." }, canUpdate: false, canSaveAgain: false });
  }

  const showing = (reportId) => { const r = result.current(); return S.sub === "price-result" && r && r.report.id === reportId; };

  /** The run is over: say whether it was saved, and move to its saved address. */
  function finished({ report, saved: rec, saveError }) {
    const mem = S.memory.get(report.id);
    if (rec && rec.record_id) {
      mem.record = rec;
      saved.remember(rec, report);
      if (showing(report.id)) {
        if (app.active()) history.replaceState(null, "", `#/price/s/${encodeURIComponent(rec.record_id)}`);
        result.saved({ record: rec, versions: saved.versionsOf(rec), state: "saved", canUpdate: true });
      }
      // An update adds a version: read the list again so the version picker has them all.
      saved.list({ fresh: true }).then(() => { if (showing(report.id)) result.saved({ record: rec, versions: saved.versionsOf(rec), state: "saved", canUpdate: true }); }).catch(() => {});
    } else {
      mem.saveError = saveError;
      if (showing(report.id)) result.saved({ state: "unsaved", saveError, canSaveAgain: canSave() && saveError && saveError.code !== "cut_off" });
      if (saveError && /^login_/.test(saveError.code || "")) toast("Your Lark login ended before the search was saved. Log in again, then use Save again.", { type: "warn" });
    }
  }

  async function run(input) {
    if (S.run) return;
    const controller = new AbortController();
    S.run = { controller, started: Date.now(), input, shown: null };
    form.paint();
    const d = RULES.depths.find((x) => x.id === input.depth) || RULES.depths[0];
    working.start(input, estimate(d.id, d.estimateMs));
    if (app.active() && location.hash !== "#/price") history.replaceState(null, "", "#/price");
    show("price-working");
    try {
      // auth.track: the login clock never ends the session in the middle of a paid run.
      const out = await auth.track(() => research(input, { signal: controller.signal, onLine: (l) => {
        working.line(l);
        if (l.type === "report") showFresh(l.report);
      } }));
      working.stop();
      if (!window.MINESKI_PREVIEW) recordTiming(d.id, Date.now() - S.run.started);
      S.run = null;
      form.paint();
      finished(out);
    } catch (e) {
      const spent = working.spent();
      S.run = null;
      form.paint();
      if (isLoginCode(e)) {
        working.stop();
        form.fill(input);
        show("price-form");
        loginEnded();
        return;
      }
      if (e && e.code === "cancelled") {
        working.stop();
        show("price-form");
        toast(`Cancelled. Your request is still here.${spent ? ` About ${usd(spent)} was spent before it stopped.` : ""}`, { type: "info" });
        form.focus();
        return;
      }
      if (app.active() && location.hash !== "#/price") history.replaceState(null, "", "#/price");
      show("price-working");
      working.fail(describePrice(e), {
        onRetry: () => run(input),
        onEdit: () => { form.fill(input); show("price-form"); form.focus(); },
      });
    }
  }

  /** Ticks changed on a saved search: the service works the price out again for everyone. */
  async function saveIncluded(recordId, included) {
    try {
      await saved.update(recordId, included);
    } catch (e) {
      if (isLoginCode(e)) { toast("Your Lark login has ended, so that change wasn't saved. Log in again.", { type: "warn" }); loginEnded(); return; }
      toast(`Your change shows here, but it couldn't be saved for everyone: ${e.userMessage || e.message}`, { type: "warn" });
    }
  }

  /** Save a report whose automatic save failed. */
  async function saveAgain(report) {
    const rec = await saved.saveAgain(report);
    const mem = S.memory.get(report.id);
    if (mem) mem.record = rec;
    if (showing(report.id)) {
      if (app.active()) history.replaceState(null, "", `#/price/s/${encodeURIComponent(rec.record_id)}`);
      result.saved({ record: rec, versions: saved.versionsOf(rec), state: "saved", canUpdate: true });
    }
    toast("Saved for everyone.", { type: "success" });
  }

  /** Open a saved search (one version). */
  async function openSaved(recordId) {
    const cur = result.current();
    if (cur && cur.record && cur.record.record_id === recordId) { show("price-result"); return; }
    const n = ++S.opening;
    show("price-loading");
    try {
      const [s] = await Promise.all([saved.open(recordId), saved.list().catch(() => null)]);
      if (n !== S.opening) return;
      if (!s || !s.report) throw Object.assign(new Error("no report"), { userMessage: "This saved search has no report to show." });
      const record = { ...s };
      delete record.report;
      show("price-result");
      result.show({ report: s.report, record, versions: saved.versionsOf(record), state: "saved", canUpdate: canSave() });
      document.title = `${title()} · Suppliers`;
    } catch (e) {
      if (n !== S.opening) return;
      if (isLoginCode(e)) { loginEnded(); return; }
      toast(e.userMessage || "That saved search couldn't be opened. Try again.", { type: "error" });
      if (app.active()) location.replace("#/price/saved");
    }
  }

  $("#cancelBtn").addEventListener("click", () => { if (S.run) S.run.controller.abort(); });
  window.addEventListener("beforeunload", (e) => { if (S.run) { e.preventDefault(); e.returnValue = ""; } });
  $("#versionSel").addEventListener("change", (e) => { location.hash = `#/price/s/${encodeURIComponent(e.target.value)}`; });
  $("#updateBtn").addEventListener("click", () => {
    const r = result.current();
    if (!r || !r.record) return;
    const versions = r.versions && r.versions.length ? r.versions : [r.record];
    updateSearch(versions[0]);
  });
  $("#savedLark").href = LARK.searchesTable;

  // ---- the service: woken when a price view opens, and said plainly when it can't be used ----
  function paintService(s) {
    const note = $("#svcNote"), text = $("#svcNoteText");
    const local = /127\.0\.0\.1|localhost/.test(priceService.url());
    let msg = "";
    if (s.state === "down") {
      msg = local
        ? `The price research service isn't running on this computer (${priceService.host()}). Start it: open a terminal in tech/anthropic-price-service and run npm start. See its README.`
        : `The price research service isn't answering (${s.detail || priceService.host()}). Try again in a minute.`;
    } else if (s.state === "outdated") msg = `The price research service is out of date (${s.detail}). Update it, then reload this page.`;
    else if (s.state === "blocked") msg = `Your browser is blocking ${priceService.host()}, probably an ad blocker or privacy extension. Allow it (or pause the blocker on this page), then reload.`;
    else if (s.state === "unset") msg = "No address is set for the price research service (SERVICES.price in js/config.js).";
    text.replaceChildren(...(msg ? [document.createTextNode(msg)] : []));
    note.hidden = !msg;
  }
  priceService.on(paintService);
  // Saved searches drawn before the service answered say they're off: draw them again once it's awake.
  let wasAwake = false;
  priceService.on((st) => {
    const awake = st.state === "awake";
    if (awake && !wasAwake && app.active() && S.sub === "price-saved") savedView.render();
    wasAwake = awake;
  });
  $("#svcRetry").addEventListener("click", () => priceService.wake({ force: true }));

  /** A price route is showing (app.js calls this after the login gate). */
  function route(hash) {
    if (!priceService.isFresh()) priceService.wake();
    let m = hash.match(/^#\/price\/r\/([^?#]+)/);
    if (m) {
      const mem = S.memory.get(decodeURIComponent(m[1]));
      if (!mem) { toast("That search was kept only until the page reloaded. If it was saved, it's in Saved searches.", { type: "warn" }); location.replace("#/price/saved"); return; }
      if (mem.record) { location.replace(`#/price/s/${encodeURIComponent(mem.record.record_id)}`); return; }
      const cur = result.current();
      show("price-result");
      if (!cur || cur.report.id !== mem.report.id) {
        result.show({ report: mem.report, record: null, versions: [], state: S.run && S.run.shown === mem.report.id ? "saving" : "unsaved",
          saveError: mem.saveError, canUpdate: false, canSaveAgain: canSave() && !!mem.saveError });
      }
      return;
    }
    m = hash.match(/^#\/price\/s\/([^?#]+)/);
    if (m) { openSaved(decodeURIComponent(m[1])); return; }
    if (/^#\/price\/saved\b/.test(hash)) { savedView.render(); show("price-saved"); return; }
    if (S.run) { show("price-working"); return; }
    if (S.sub === "price-working" && $("#bigLoader").classList.contains("is-error")) { show("price-working"); return; }
    show("price-form");
  }

  /** "Check today's price" on a record: the form, filled in with the item's name only. */
  function prefill(name) {
    if (S.run) { toast("A search is already running. Wait for it to finish first.", { type: "info" }); return; }
    const v = { name: String(name || "").trim(), details: "", depth: RULES.defaultDepth };
    form.fill(v);
    saveDraft(v);
    S.sub = "price-form";
  }

  return { route, prefill, view: () => S.sub, title, focus: () => form.focus() };
}
