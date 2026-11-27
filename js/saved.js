/*
 * The saved searches: every finished search, kept by the price research service in a Lark table
 * everyone can open. This is the page's side of it (no DOM): the list (read again after
 * RULES.savedFreshMs), versions grouped by search, one search with its report, and changes.
 *
 *   list({ fresh })        every saved search, light, newest first (cached)
 *   groups(list)           [{ search_id, latest, versions }]: one per search, its versions newest first
 *   open(recordId)         one version with its report (cached; reports never change but by update)
 *   update(recordId, ids)  the listings that count changed: the service works the price out again
 *   saveAgain(report)      save a report whose automatic save failed
 *   remember(record, report)  a search this tab just saved, so it shows at once
 *   available()            false when the service says saved searches are off (no login, old service)
 */
import { PRICE as RULES } from "./config.js";
import { api, priceService } from "./net.js";

const S = { list: null, at: 0, loading: null, reports: new Map() };

export function available() {
  const info = priceService.status.info || {};
  return !!(info.searches && info.searches.available);
}

/** Every saved search, light, newest first. Read again after RULES.savedFreshMs, or when `fresh`. */
export async function list({ fresh = false } = {}) {
  if (!fresh && S.list && Date.now() - S.at < RULES.savedFreshMs) return S.list;
  if (S.loading) return S.loading;
  S.loading = (async () => {
    try {
      const j = await api("GET", "/searches");
      S.list = Array.isArray(j.searches) ? j.searches : [];
      S.at = Date.now();
      return S.list;
    } finally { S.loading = null; }
  })();
  return S.loading;
}

/** What's known now, without asking (null before the first read). */
export const cached = () => S.list;

/** One group per search: its versions newest first; groups by their newest version. */
export function groups(records = S.list || []) {
  const by = new Map();
  for (const r of records) {
    const key = r.search_id || r.record_id;
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(r);
  }
  return [...by.entries()].map(([search_id, versions]) => {
    versions.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    return { search_id, latest: versions[0], versions };
  }).sort((a, b) => String(b.latest.created_at).localeCompare(String(a.latest.created_at)));
}

/** The versions of the search a record belongs to, newest first. */
export function versionsOf(record) {
  const g = groups().find((x) => x.versions.some((v) => v.record_id === record.record_id) || (record.search_id && x.search_id === record.search_id));
  return g ? g.versions : [record];
}

/** One version with its report: { ...record, report }. */
export async function open(recordId) {
  if (S.reports.has(recordId)) return S.reports.get(recordId);
  const j = await api("GET", `/searches/${encodeURIComponent(recordId)}`);
  const s = j.search || null;
  if (s && s.report) S.reports.set(recordId, s);
  return s;
}

function patchList(record) {
  if (!S.list) return;
  const i = S.list.findIndex((r) => r.record_id === record.record_id);
  const light = { ...record };
  delete light.report;
  if (i >= 0) S.list[i] = { ...S.list[i], ...light }; else S.list.unshift(light);
}

/** A search this tab just saved, so the list and the duplicate check know it at once. */
export function remember(record, report) {
  if (!record || !record.record_id) return;
  patchList(record);
  if (report) S.reports.set(record.record_id, { ...record, report });
}

/** The listings that count changed: the service works the price out again and saves it. */
export async function update(recordId, included) {
  const j = await api("PATCH", `/searches/${encodeURIComponent(recordId)}`, { included });
  const s = j.search;
  if (s) { patchList(s); if (s.report) S.reports.set(recordId, s); }
  return s;
}

/** Save a report whose automatic save failed. Resolves the new record. */
export async function saveAgain(report) {
  const j = await api("POST", "/searches", { report });
  if (j.search) remember(j.search, { ...report, search_id: j.search.search_id });
  return j.search;
}

/** Whether the table has every column (Settings): { ready, missing }. */
export const tableStatus = () => api("GET", "/searches/setup").then((j) => j.table);
/** Add the missing columns, as the person logged in. */
export const setUpTable = () => api("POST", "/searches/setup", {}).then((j) => { S.at = 0; return j.table; });
