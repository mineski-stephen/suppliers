/* How things are written on screen (pure: no DOM). Money as "PHP 1,250.00" (Suppliers' format),
   dates "Nov 23, 2026", durations "1m 42s", run costs "US$0.62". */

/** An http(s) address safe to put in a link, or "" (javascript:, data: and the rest never are). */
export function safeUrl(u) {
  try {
    const x = new URL(String(u || "").trim());
    return x.protocol === "https:" || x.protocol === "http:" ? x.href : "";
  } catch (_) { return ""; }
}

/** A product photo's address safe for an <img>: https, or an inline picture (data:image/…); else "". */
export function safeImage(u) {
  const s = String(u || "").trim();
  if (/^data:image\/(png|jpeg|gif|webp|svg\+xml)[;,]/i.test(s) && s.length < 100000) return s;
  try { const x = new URL(s); return x.protocol === "https:" ? x.href : ""; } catch (_) { return ""; }
}

/** "Nov 27, 2026, 3:40 PM" (Manila time), for telling a search's versions apart; "" when not a date. */
export function dayTime(iso) {
  const t = Date.parse(String(iso || ""));
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" }) : "";
}

/** "PHP 1,250.00"; "-" when there's no amount. */
export function money(v, cur = "PHP") {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return "-";
  return `${cur ? `${cur} ` : ""}${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** "US$0.62" (run costs: cents, or a tenth of a cent under 10 cents). */
export function usd(v) {
  const n = Number(v) || 0;
  return `US$${n < 0.1 ? n.toFixed(3) : n.toFixed(2)}`;
}

/** "Nov 23, 2026" from an ISO date or time; "" when it isn't one. */
export function day(iso) {
  const t = Date.parse(String(iso || "").length === 7 ? `${iso}-01` : String(iso || ""));
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila" }) : "";
}

/** "Nov 2026" for a month-only date, else day(). */
export const pageDay = (s) => (/^\d{4}-\d{2}$/.test(String(s || "")) ? new Date(`${s}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }) : day(s));

/** "45s", "1m 42s", "12m". */
export function duration(ms) {
  const s = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60), r = s % 60;
  return m >= 10 || !r ? `${m}m` : `${m}m ${String(r).padStart(2, "0")}s`;
}

/** "about 2 minutes" / "about 45 seconds" for an estimate. */
export function roughly(ms) {
  const s = Math.round((Number(ms) || 0) / 1000);
  if (s < 90) return `about ${Math.max(10, Math.round(s / 5) * 5)} seconds`;
  const m = Math.round(s / 60);
  return `about ${m} minute${m === 1 ? "" : "s"}`;
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
