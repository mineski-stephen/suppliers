/*
 * "Was this searched before?" (pure). Names are compared by their words: lower case, plurals
 * folded ("chairs" = "chair"), everyday words dropped, and model numbers ("C920", "27in") counting
 * double. Words also match when they're spelled a little differently: same first letter, and one
 * letter apart for words of 6 letters or more, two for 9 or more ("monobloc" = "monoblock",
 * "tarpulin" = "tarpaulin"). Model numbers and shorter words must match exactly, so "AA" never
 * matches "AAA", "chair" never matches "chain", and "C920" never matches "C922". Two names are
 * alike when the words they share make up most of the shorter one, so "monoblock chair" matches "Monoblock chairs, white" and "Logitech C920 webcam" matches
 * "Logitech C920 HD Pro", but "AA batteries" doesn't match "AAA batteries".
 */

const STOP = new Set(["the", "and", "for", "with", "of", "a", "an", "in", "on", "to", "per", "pc", "pcs", "piece", "pieces", "unit", "units",
  "set", "sets", "new", "used", "price", "prices", "cost", "brand", "original", "philippines", "ph", "manila", "x"]);

/** The telling words of a name, each with its weight (2 for model numbers). */
export function words(text) {
  const out = new Map();
  for (const raw of String(text || "").toLowerCase().normalize("NFKC").split(/[^a-z0-9]+/)) {
    if (!raw || STOP.has(raw)) continue;
    const w = raw.length > 3 && raw.endsWith("s") && !raw.endsWith("ss") ? raw.slice(0, -1) : raw;
    if (STOP.has(w) || (w.length < 2 && !/\d/.test(w))) continue;
    out.set(w, /\d/.test(w) && /[a-z]/.test(w) ? 2 : 1);
  }
  return out;
}

/** Letters to change, add or drop to turn a into b, stopping early past `max`. */
export function distance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, row[j]);
    }
    if (best > max) return max + 1;
    prev = row;
  }
  return prev[b.length];
}

/** Are two words the same word, allowing for a slip in spelling? */
export function sameWord(a, b) {
  if (a === b) return true;
  if (/\d/.test(a) || /\d/.test(b)) return false;   // model numbers match exactly
  const short = Math.min(a.length, b.length);
  if (short < 6 || a[0] !== b[0]) return false;
  const max = short >= 9 ? 2 : 1;
  return distance(a, b, max) <= max;
}

/** 0 to 1: the weight of the shared words over the shorter name's weight. */
export function similarity(a, b) {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return 0;
  const total = (m) => [...m.values()].reduce((t, v) => t + v, 0);
  const others = [...y.keys()];
  let shared = 0;
  for (const [w, v] of x) if (y.has(w) || others.some((o) => sameWord(w, o))) shared += v;
  return Math.min(1, shared / Math.min(total(x), total(y)));
}

/** The saved searches (groups from saved.js) whose name is like this one, most alike first. */
export function findSimilar(name, groups, { min = 0.75, max = 3 } = {}) {
  return groups.map((g) => ({ group: g, score: similarity(name, g.latest.item) }))
    .filter((m) => m.score >= min)
    .sort((a, b) => b.score - a.score || String(b.group.latest.created_at).localeCompare(String(a.group.latest.created_at)))
    .slice(0, max);
}
