/*
 * Networking: the shared Lark proxy (adapted from Fetch's js/net.js).
 *
 * - Free Render services sleep when idle, so the proxy is woken on page load, from the login
 *   screen, before the login exchange and before every load, and Lark reads are retried while
 *   it starts. Suppliers never writes, so every Lark call here is a read.
 * - The Lark proxy has two addresses (SERVICES.lark.urls: Cloudflare, then Render). A read that
 *   can't reach the one in use moves to the other at once. The login exchange is sent once: the
 *   proxy is checked (and maybe swapped) before it, never resent after.
 * - Awake means GET / answered with the service's own JSON (not Render's "starting" page).
 *   The answer is also checked for compatibility (version, allowed CORS headers).
 * - Two instant network failures while online almost always mean an ad blocker or privacy
 *   extension; that's counted per service and reported plainly with the host to allow.
 * - Failures are facts (LarkError); describe() turns them into sentences when shown.
 * - Pricing search calls the price research service (api, research) with the same Lark token;
 *   its failures are ServiceError, worded by describePrice().
 */
import { APP, SERVICES } from "./config.js";
import { cfg } from "./settings.js";
import { sleep } from "./ui.js";
import { LarkError, DEAD_TOKEN_CODES, describe as describeError, incompatible,
  ServiceError, PRICE_LOGIN_CODES, describePrice as describePriceError } from "./errors.js";
import { readLines } from "./ndjson.js";

export { LarkError, ServiceError };

const PING_TIMEOUT_MS = 20000;        // per wake attempt
const WAKE_BUDGET_MS = 180000;        // give up after about 3 minutes
const SLOW_AFTER_MS = 1200;           // "Waking up" shows after this long without an answer
const BLOCKER_MS = 600;               // two failures faster than this while online: a blocker
const READ_TIMEOUT_MS = 60000;
const READ_WAITS = [1500, 3000, 6000, 12000, 20000];

const hostOf = (url) => { try { return new URL(url).host; } catch (_) { return url || ""; } };

// ---- services ------------------------------------------------------------------------
/** One status object per service: state is unset | unknown | waking | awake | down | blocked | outdated.
 *  A service may have several addresses (`urls`, in order of preference: the Lark proxy runs on
 *  Cloudflare and on Render). It uses one at a time, url(), and moves to the next when that one
 *  can't be reached; status.backup says it's not on the first. */
export function createService({ id, label, urls, def, freshMs }) {
  const status = { state: "unknown", detail: "", version: "", info: {}, checkedAt: 0, backup: false };
  const listeners = new Set();
  const quickFails = new Map();   // address -> instant failures in a row
  const blocked = new Set();      // addresses this browser blocks
  let active = 0, waking = null;
  const set = (patch) => { Object.assign(status, patch); listeners.forEach((fn) => fn(status)); };
  const list = () => (urls() || []).map((u) => String(u || "").replace(/\/+$/, "")).filter(Boolean);
  const current = () => { const l = list(); if (active >= l.length) active = 0; return l[active] || ""; };
  const use = (i) => { active = i; status.backup = i > 0; };

  /** One GET / of one address: { r: "ok" | "retry" | "stop", state, detail, version, info }. */
  async function check(u) {
    const started = performance.now();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), PING_TIMEOUT_MS);
    try {
      const res = await fetch(`${u}/`, { cache: "no-store", signal: ctl.signal });
      quickFails.set(u, 0);
      blocked.delete(u);
      if (res.status >= 400 && res.status < 500) return { r: "stop", state: "down", detail: `answered HTTP ${res.status}` };
      const info = res.ok && /json/.test(res.headers.get("content-type") || "") ? await res.json().catch(() => null) : null;
      if (!info) return { r: "retry" };                          // Render's "starting" page, or a 5xx
      if (def.service && info.service !== def.service) {
        return { r: "stop", state: "down", detail: "answered, but it isn't this service (check the address)" };
      }
      const problem = incompatible(info, def);
      return { r: "ok", state: problem ? "outdated" : "awake", detail: problem, version: String(info.version || ""), info };
    } catch (_) {
      return noteFailure(u, started) ? { r: "stop", state: "blocked", detail: "blocked by this browser" } : { r: "retry" };
    } finally {
      clearTimeout(timer);
    }
  }
  /** A request to `u` threw. Two instant ones in a row while online = this browser blocks it. True if blocked. */
  function noteFailure(u, startedAt) {
    if (performance.now() - startedAt < BLOCKER_MS && navigator.onLine !== false) {
      const n = (quickFails.get(u) || 0) + 1;
      quickFails.set(u, n);
      if (n >= 2) blocked.add(u);
    }
    return blocked.has(u);
  }

  const svc = {
    id, label, status, def,
    url: current,
    host: () => hostOf(current()),
    /** Every address's host, in order (the first is the usual one). */
    hosts: () => list().map(hostOf),
    /** The hosts this browser blocks (all of them, when the service is "blocked"). */
    blockedHosts: () => list().filter((u) => blocked.has(u)).map(hostOf),
    count: () => list().length,
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    isFresh: () => status.state === "awake" && Date.now() - status.checkedAt < freshMs,
    isBlocked: () => status.state === "blocked",
    /** A request to the service worked: clears a blocked state, keeps it marked awake. */
    worked() {
      quickFails.set(current(), 0);
      blocked.delete(current());
      if (status.state !== "awake" && status.state !== "outdated") set({ state: "awake", detail: "", checkedAt: Date.now() });
      else status.checkedAt = Date.now();
    },
    /** A request to the service threw (not an HTTP error). If this browser blocks the address,
     *  the next one is used; with none left, the service is "blocked". */
    threw(startedAt) {
      if (!noteFailure(current(), startedAt)) return;
      if (!svc.failover()) set({ state: "blocked", detail: "blocked by this browser" });
    },
    /** Something failed: the next call checks the service again first (see wake). */
    suspect() { status.checkedAt = 0; },
    /** Move to the next address this browser doesn't block. True if there was one. The new one
     *  isn't known to be awake yet, so it counts as not fresh. */
    failover() {
      const l = list();
      for (let step = 1; step < l.length; step++) {
        const i = (active + step) % l.length;
        if (!blocked.has(l[i])) { use(i); set({ checkedAt: 0 }); return true; }
      }
      return false;
    },
    /** Wake the service: GET / of the address in use, then the others, until one answers, for
     *  about 3 minutes (2 s, backing off to 15 s). Resolves true once one is awake and
     *  compatible, and keeps using that one. One loop is shared by every caller. */
    wake({ force = false } = {}) {
      if (!list().length) { set({ state: "unset", detail: "" }); return Promise.resolve(false); }
      if (!force && svc.isFresh()) return Promise.resolve(true);
      if (waking) return waking;
      waking = (async () => {
        const until = Date.now() + WAKE_BUDGET_MS;
        const stopped = new Map();   // address -> why it won't answer (this wake)
        let wait = 2000;
        const slow = setTimeout(() => { if (status.state !== "awake") set({ state: "waking", detail: "" }); }, SLOW_AFTER_MS);
        try {
          for (;;) {
            const l = list();
            let outdated = null, retrying = false;
            for (let step = 0; step < l.length; step++) {
              const i = (active + step) % l.length;
              if (stopped.has(l[i])) continue;
              const c = await check(l[i]);
              if (c.r === "ok" && c.state === "awake") {
                use(i);
                set({ state: "awake", detail: "", version: c.version, info: c.info, checkedAt: Date.now() });
                return true;
              }
              if (c.r === "ok") outdated = outdated || { i, c };
              else if (c.r === "stop") stopped.set(l[i], c);
              else retrying = true;
            }
            // None awake. Out of date counts once nothing else might still wake up.
            if (outdated && !retrying) {
              use(outdated.i);
              const c = outdated.c;
              set({ state: "outdated", detail: c.detail, version: c.version, info: c.info, checkedAt: Date.now() });
              return false;
            }
            if (stopped.size >= l.length) {
              const why = [...stopped.values()];
              const all = why.every((c) => c.state === "blocked");
              const c = all ? { state: "blocked", detail: "blocked by this browser" } : why.find((x) => x.state !== "blocked");
              set({ state: c.state, detail: c.detail });
              return false;
            }
            if (Date.now() > until) { set({ state: "down", detail: "no answer for 3 minutes" }); return false; }
            set({ state: "waking", detail: "" });
            await sleep(wait);
            wait = Math.min(wait * 1.6, 15000);
          }
        } finally {
          clearTimeout(slow);
          waking = null;
        }
      })();
      return waking;
    },
  };
  return svc;
}

export const larkService = createService({ id: "lark", label: "Connection service", def: SERVICES.lark, freshMs: 60000,
  urls: () => cfg().larkUrls });
// The Line Items tab's service (anthropic-ce on Cloudflare). Not in `services`: it is optional, so a
// problem with it never stops the page or shows the "blocked" note; the tab just stays hidden.
export const ceService = createService({ id: "ce", label: "Line item service", def: SERVICES.ce, freshMs: 60000,
  urls: () => cfg().ceUrls });
// Pricing search's service (the price research service). Not in `services` either: it is woken only
// when a Pricing search view opens, so a problem with it never steers the rest of the page.
export const priceService = createService({ id: "price", label: "Price research service", def: SERVICES.price, freshMs: 60000,
  urls: () => cfg().priceUrls });
export const services = [larkService];

/** Subscribe to every service's status changes. */
export const onAnyService = (fn) => { const offs = services.map((s) => s.on(fn)); return () => offs.forEach((off) => off()); };

/** The hosts of every service the browser is blocking. */
export const blockedHosts = () => services.flatMap((s) => (s.isBlocked() ? s.blockedHosts() : []));

/** One plain sentence for a failure, with what the page knows about the services. */
export const describe = (err, extra = {}) => describeError(err,
  { app: APP.name, host: larkService.host(), blocked: blockedHosts(), redirect: extra.redirect, origin: location.origin });

/** An "unreachable" fact for when the wake gave up (its reason is in the service status). */
export const unreachable = () => new LarkError("connection service unreachable", { network: true });

export const viaProxy = (url) => `${larkService.url()}/proxy?url=${encodeURIComponent(url)}`;

// ---- the line-item service -----------------------------------------------------------------
/** GET a path of the line-item service with the person's Lark token. Resolves with the JSON body;
 *  throws LarkError { status, code, userMessage } with the service's own sentence when it refuses. */
export async function ceGet(path, token, { timeout = READ_TIMEOUT_MS } = {}) {
  const res = await send(ceService, `${ceService.url()}${path}`, { method: "GET", cache: "no-store",
    headers: token ? { Authorization: `Bearer ${token}` } : {} }, timeout);
  const json = await res.json().catch(() => null);
  if (res.ok && json && !json.error) return json;
  const e = (json && json.error) || {};
  throw new LarkError(`line items: HTTP ${res.status}${e.code ? ` ${e.code}` : ""}`,
    { status: res.status, code: e.code || "", userMessage: e.message || `The line item service answered HTTP ${res.status}.` });
}

// ---- Lark calls ---------------------------------------------------------------------------
let onDeadToken = null;
/** auth.js registers what happens when Lark says the login is dead (it ends the session). */
export const setDeadTokenHandler = (fn) => { onDeadToken = fn; };

async function send(service, url, init, timeout) {
  const started = performance.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(url, { ...init, signal: ctl.signal });
    service.worked();
    return res;
  } catch (e) {
    service.threw(started);
    service.suspect();   // the next call checks the service (and may move to its other address) first
    throw new LarkError(ctl.signal.aborted ? "no answer in time" : e.message, { network: true, timedOut: ctl.signal.aborted });
  } finally {
    clearTimeout(timer);
  }
}

/** One Lark call through the proxy. Resolves with the JSON body; throws LarkError carrying
 *  {network | status, json | raw}. Reads (`read`) are retried while the proxy wakes up and after
 *  a rate limit. The login code exchange is not a read: it is sent exactly once (`timeout` 45 s). */
export async function lark(method, url, { token, body, read = false, timeout = 0 } = {}) {
  const init = { method, headers: {}, cache: "no-store" };
  if (token) init.headers.Authorization = `Bearer ${token}`;
  if (method !== "GET") {
    init.headers["Content-Type"] = "application/json; charset=utf-8";
    init.body = JSON.stringify(body || {});
  }
  const ms = timeout || READ_TIMEOUT_MS;
  const waits = read ? READ_WAITS : [];
  if (!read && !larkService.isFresh() && !await larkService.wake()) throw unreachable();   // sent once: make sure of the proxy first
  let hops = 0;   // a read's moves to the other proxy during this call
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await send(larkService, viaProxy(url), init, ms);
    } catch (e) {
      if (!read) throw e;   // never resent
      if (hops < larkService.count() - 1 && larkService.failover()) { hops++; continue; }   // the other proxy, at once
      if (larkService.isBlocked() || attempt >= waits.length) throw e;
      await sleep(waits[attempt]);
      continue;
    }
    if (read && [502, 503, 504].includes(res.status)) {
      if (hops < larkService.count() - 1 && larkService.failover()) { hops++; continue; }
      if (attempt < waits.length) { await sleep(waits[attempt]); continue; }
    }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) { /* not JSON */ }
    if (!json || typeof json !== "object") {
      throw new LarkError(`HTTP ${res.status}, not JSON`, { status: res.status, raw: text.slice(0, 2000) });
    }
    // Lark reports failures in the body (code != 0); bodies without a code are the proxy's own.
    const ok = json.code !== undefined ? Number(json.code) === 0 : !json.error;
    if (ok) return json;
    const code = Number(json.code);
    if (read && [1254290, 99991400].includes(code) && attempt < 2) { await sleep(1200); continue; }
    const dead = !!token && DEAD_TOKEN_CODES.includes(code);
    if (dead && onDeadToken) onDeadToken();
    throw new LarkError("Lark error", { status: res.status, json, deadToken: dead });
  }
}

// ---- the price research service (Pricing search) --------------------------------------------
const isLocalUrl = (u) => { try { return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(u).hostname); } catch (_) { return false; } };

let priceToken = () => "";
/** app.js gives the price calls the person's live Lark token (auth.token). */
export const setPriceTokenSource = (fn) => { priceToken = fn; };

/** One plain sentence for a Pricing search failure. */
export const describePrice = (err) => describePriceError(err, { host: priceService.host(), local: isLocalUrl(priceService.url()) });

/** Wake the price service before a call; throws ServiceError when it can't be used. */
async function priceReady() {
  if (!priceService.isFresh() && !await priceService.wake()) {
    const s = priceService.status;
    if (s.state === "outdated") throw new ServiceError(s.detail, { code: "outdated" });
    throw new ServiceError(s.detail || "not answering", { code: "network", network: true });
  }
}
/** A refusal from the price service. A dead login goes down the same path as Lark's (auth.end). */
function priceRefusal(res, j, token) {
  const e = (j && j.error) || {};
  const code = e.code || `http_${res.status}`;
  if (token && res.status === 401 && PRICE_LOGIN_CODES.includes(code) && onDeadToken) onDeadToken();
  return new ServiceError(e.message || `HTTP ${res.status}`, { code, status: res.status,
    userMessage: e.message || `The price research service answered HTTP ${res.status}. Try again.` });
}
const priceHeaders = (token, json) => ({ ...(json ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) });

/** One JSON call to the price service (the saved searches) as the person. Resolves the JSON; throws ServiceError. */
export async function api(method, path, body, { timeout = 30000 } = {}) {
  await priceReady();
  const token = priceToken();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  const started = performance.now();
  let res;
  try {
    res = await fetch(`${priceService.url()}${path}`, { method, headers: priceHeaders(token, body !== undefined),
      body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store", signal: ctl.signal });
    priceService.worked();
  } catch (e) {
    priceService.threw(started);
    throw new ServiceError((e && e.message) || "network error", { code: ctl.signal.aborted ? "timeout" : "network", network: true });
  } finally {
    clearTimeout(timer);
  }
  const j = await res.json().catch(() => null);
  if (!res.ok) throw priceRefusal(res, j, token);
  return j || {};
}

const SAVE_CUT = { code: "cut_off", message: "The connection closed before the search was saved. It may still have been saved: check Saved searches." };

/**
 * Run one search. onLine(line) gets every line as it arrives: progress, then the report (show it
 * at once), then whether it was saved. Resolves { report, saved, saveError } when the stream ends;
 * throws ServiceError (code "cancelled" when `signal` fired). Never resent: each run costs money.
 */
export async function research(input, { signal = null, onLine = () => {} } = {}) {
  await priceReady();
  const token = priceToken();
  const started = performance.now();
  let res;
  try {
    res = await fetch(`${priceService.url()}/research`, { method: "POST", headers: priceHeaders(token, true),
      body: JSON.stringify(input), cache: "no-store", signal });
    priceService.worked();
  } catch (e) {
    if (signal && signal.aborted) throw new ServiceError("Cancelled.", { code: "cancelled" });
    priceService.threw(started);
    priceService.suspect();
    throw new ServiceError((e && e.message) || "network error", { code: "network", network: true });
  }
  if (!res.ok || !/ndjson/.test(res.headers.get("content-type") || "")) {
    throw priceRefusal(res, await res.json().catch(() => null), token);
  }
  let report = null, saved = null;
  const seen = (l) => {
    if (l && l.type === "report") report = l.report;
    if (l && l.type === "saved") saved = l;
    onLine(l);
  };
  let last;
  try {
    last = await readLines(res.body, seen);
  } catch (e) {
    if (report) return { report, saved: null, saveError: SAVE_CUT };
    if (signal && signal.aborted) throw new ServiceError("Cancelled.", { code: "cancelled" });
    throw new ServiceError("the stream broke", { code: "cut_off" });
  }
  if (last && last.type === "error") throw new ServiceError(last.error.message, { code: last.error.code, userMessage: last.error.message });
  if (!report) throw new ServiceError("the stream ended without a report", { code: signal && signal.aborted ? "cancelled" : "cut_off" });
  return { report, saved: saved && saved.saved, saveError: saved ? saved.error : SAVE_CUT };
}
