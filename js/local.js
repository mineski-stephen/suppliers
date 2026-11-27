/*
 * What this browser keeps (never sent anywhere):
 *   <key>.timings   localStorage: how long each depth took here (the working screen's estimate)
 *   <key>.draft     sessionStorage, this tab only: the form as typed, so a reload or a cancelled
 *                   run keeps it
 * Searches themselves are kept in the shared Lark table (saved.js), not here.
 *
 * Storage that never throws (private mode, blocked site data): the page works without it.
 * No DOM, so it runs in Node tests with a stand-in localStorage.
 */
import { APP } from "./config.js";

// Preview mode (?preview, tests/preview-shim.js) keeps its own keys, so it never mixes with real use.
// Keys sit under `${APP.key}.price` (suppliers.price.*), where the Price check demo kept them.
const PREFIX = globalThis.MINESKI_PREVIEW ? `${APP.key}.price.preview` : `${APP.key}.price`;
const K = { timings: `${PREFIX}.timings`, draft: `${PREFIX}.draft` };

function get(area, key) {
  try { return JSON.parse(globalThis[`${area}Storage`].getItem(key)); } catch (_) { return null; }
}
function set(area, key, value) {
  try {
    const s = globalThis[`${area}Storage`];
    if (value === undefined) s.removeItem(key); else s.setItem(key, JSON.stringify(value));
    return true;
  } catch (_) { return false; }
}

/** Note how long a search at this depth took. */
export function recordTiming(depth, ms) {
  const t = get("local", K.timings) || {};
  const list = Array.isArray(t[depth]) ? t[depth] : [];
  list.push(Math.round(ms));
  t[depth] = list.slice(-5);
  set("local", K.timings, t);
}

/** The usual run length at this depth here: the median of the last five, else `fallback`. */
export function estimate(depth, fallback) {
  const t = get("local", K.timings) || {};
  const list = (Array.isArray(t[depth]) ? t[depth] : []).filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  return list.length ? list[Math.floor(list.length / 2)] : fallback;
}

export const draft = () => get("session", K.draft);
export const saveDraft = (d) => set("session", K.draft, d);
