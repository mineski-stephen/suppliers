/* The service answers a research request with JSON lines (application/x-ndjson): progress first,
   then exactly one "report" or "error" line; a report is followed by a "saved" line. See
   tech/anthropic-price-service/src/ndjson.js for the line types. Pure. */

/** Split NDJSON text into objects. Returns [objects, rest]; rest is an unfinished last line. */
export function parseLines(buf) {
  const out = [];
  const parts = String(buf).split("\n");
  const rest = parts.pop();
  for (const p of parts) {
    const s = p.trim();
    if (!s) continue;
    try { out.push(JSON.parse(s)); } catch (_) { /* a broken line is skipped */ }
  }
  return [out, rest];
}

/** Read a response body of JSON lines, calling onLine for each. Resolves the last "report" or
 *  "error" line, or null when the stream ended without one (it was cut off). */
export async function readLines(body, onLine = () => {}) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "", last = null;
  const take = (lines) => {
    for (const l of lines) {
      if (l && (l.type === "report" || l.type === "error")) last = l;
      onLine(l);
    }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buf += value;
    const [lines, rest] = parseLines(buf);
    buf = rest;
    take(lines);
    if (done) break;
  }
  if (buf.trim()) take(parseLines(`${buf}\n`)[0]);
  return last;
}
