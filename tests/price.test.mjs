// Pricing search's pure logic (moved from the Price check demo), offline: the price statistics, "searched before?", the saved searches'
// versions, the stream reader, what this browser keeps, formats, and that report text is never put
// into the page as HTML. Run: npm test
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

// local.js and net.js use localStorage, sessionStorage and location: stand-ins for Node.
class Mem { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
globalThis.localStorage = new Mem();
globalThis.sessionStorage = new Mem();
globalThis.location = new URL("http://127.0.0.1:9125/");
// saved.js reaches Suppliers' net.js, whose ui.js listens on the page: listeners that do nothing.
globalThis.document = { addEventListener() {} };
globalThis.window = globalThis.window || { addEventListener() {} };

const { analyse, confidence, defaultIncluded, excludedReason, canInclude, isOld, quantile, prefersNew, reasonIn, priceOf, REASONS } = await import("../js/stats.js");
const { words, similarity, findSimilar, sameWord, distance } = await import("../js/similar.js");
const { groups } = await import("../js/saved.js");
const { parseLines, readLines } = await import("../js/ndjson.js");
const L = await import("../js/local.js");
const { safeUrl, safeImage, money, usd, duration, roughly, day, dayTime } = await import("../js/price-format.js");
const { versionAtLeast, incompatible, describePrice: describe, ServiceError } = await import("../js/errors.js");

const fixture = (name) => readFileSync(new URL(`./price-fixtures/${name}`, import.meta.url), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const REPORT = fixture("preview.ndjson").find((l) => l.type === "report").report;
const SAVED = JSON.parse(readFileSync(new URL("./price-fixtures/preview-saved.json", import.meta.url), "utf8"));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test("by default a listing counts when its page came up, it's in pesos, comparable, the same product and new", () => {
  const ids = defaultIncluded(REPORT);
  const unverified = REPORT.listings.find((l) => l.verification.status === "unverified");
  assert.ok(!ids.includes(unverified.id));
  assert.equal(excludedReason(unverified, "PHP"), "Its page never came up in the research");
  assert.equal(excludedReason({ ...REPORT.listings[0], currency: "USD" }, "PHP"), "In another currency");
  assert.equal(excludedReason({ ...REPORT.listings[0], comparable_price: null }, "PHP"), "Can't be compared per unit");
  assert.equal(excludedReason({ ...REPORT.listings[0], match: "substitute" }, "PHP"), "A different product");
  assert.equal(canInclude({ ...REPORT.listings[0], match: "substitute" }, "PHP"), true, "a substitute may be ticked in");
  assert.equal(canInclude(unverified, "PHP"), false, "an unseen page never counts");
  const old = REPORT.listings.find((l) => l.page_date === "2025-06");
  assert.ok(!ids.includes(old.id), "an offer older than 12 months is left out");
  assert.equal(excludedReason(old, "PHP", { now: Date.UTC(2026, 10, 24) }), "Older than 12 months");
  assert.equal(excludedReason(old, "PHP", { now: Date.UTC(2026, 3, 1) }), "", "not old yet in April 2026");
  assert.equal(canInclude(old, "PHP"), true, "an old offer may be ticked back in");
  assert.equal(excludedReason({ ...old, verification: { status: "checked", via: "costings" } }, "PHP"), "", "past CE lines count whatever their age");
});

test("used listings count only when there aren't new ones to go by", () => {
  const used = REPORT.listings.find((l) => l.condition === "used");
  assert.ok(prefersNew(REPORT));
  assert.ok(!defaultIncluded(REPORT).includes(used.id));
  assert.equal(reasonIn(REPORT, used), REASONS.used);
  assert.ok(canInclude(used, "PHP"), "a used one may be ticked in");
  const onlyUsed = { ...REPORT, listings: [used, { ...used, id: "u2", price: 400, comparable_price: 400 }] };
  assert.deepEqual(defaultIncluded(onlyUsed), [used.id, "u2"]);
});

test("the typical price is the median of the counted prices, with unusual ones set aside", () => {
  const st = analyse(REPORT.listings, new Set(defaultIncluded(REPORT)), { outliersFrom: 5 });
  const designer = REPORT.listings.find((l) => l.price === 6500);
  assert.ok(st.outliers.has(designer.id), "₱6,500 is set aside");
  assert.equal(st.n, 6);
  assert.equal(st.min, 780);
  assert.equal(st.max, 1299);
  near(st.median, (899 + 1195) / 2);
  assert.ok(st.checked >= 5);
  const fewer = analyse(REPORT.listings.slice(0, 3), new Set(REPORT.listings.slice(0, 3).map((l) => l.id)), { outliersFrom: 5 });
  assert.equal(fewer.outliers.size, 0, "under five prices nothing is set aside");
  assert.deepEqual(analyse(REPORT.listings, new Set()).n, 0);
  near(quantile([1, 2, 3, 4], 0.5), 2.5);
});

test("the price the service saves is the one the page works out", () => {
  const p = priceOf(REPORT);
  assert.equal(p.typical, 1047);
  assert.deepEqual(p.included, defaultIncluded(REPORT));
  assert.deepEqual(REPORT.price, p, "the recording carries the same price");
  const two = priceOf(REPORT, ["l1", "l2", "nope"]);
  assert.deepEqual(two.included, ["l1", "l2"], "unknown ids are dropped");
  assert.equal(priceOf(REPORT, []).typical, null);
  assert.equal(priceOf(REPORT, []).confidence, "none");
});

test("confidence says why", () => {
  const st = analyse(REPORT.listings, new Set(defaultIncluded(REPORT)));
  const c = confidence(st, { now: Date.UTC(2026, 10, 23) });
  assert.equal(c.level, "high");
  assert.match(c.reason, /^6 prices, \d seen on their pages, (close|fairly close) together/);
  assert.equal(confidence({ n: 0 }).level, "none");
  const thin = analyse(REPORT.listings.slice(0, 2), new Set(REPORT.listings.slice(0, 2).map((l) => l.id)));
  assert.equal(confidence(thin).level, "low");
  assert.equal(isOld("2025-06", { now: Date.UTC(2026, 10, 23) }), true);
  assert.equal(isOld("2026-11", { now: Date.UTC(2026, 10, 23) }), false);
  assert.equal(isOld("", { now: Date.UTC(2026, 10, 23) }), false);
});

test("searched before? names match by their telling words", () => {
  assert.deepEqual([...words("Monoblock Chairs, white (pcs)").keys()], ["monoblock", "chair", "white"]);
  assert.equal(words("Logitech C920").get("c920"), 2, "a model number counts double");
  assert.equal(similarity("monoblock chair", "Monoblock chairs, white"), 1);
  assert.equal(similarity("Logitech C920 webcam", "Logitech C920 HD Pro"), 0.75);
  assert.ok(similarity("AA batteries", "AAA batteries") < 0.75);
  assert.ok(similarity("office chair", "monoblock chair") < 0.75);
  assert.equal(similarity("", "chair"), 0);
  const g = groups(SAVED.searches);
  const found = findSimilar("white monoblock chairs", g);
  assert.equal(found.length, 1);
  assert.equal(found[0].group.search_id, "pspreview001");
  assert.deepEqual(findSimilar("LED wall rental", g), []);
});

test("searched before? allows a slip in spelling, but not in short words or model numbers", () => {
  assert.equal(similarity("Monobloc chair", "Monoblock chair"), 1);
  assert.equal(similarity("monobloc chairs", "Monoblock chair, white"), 1);
  assert.ok(sameWord("tarpulin", "tarpaulin"));
  assert.ok(sameWord("speakr", "speaker"), "one letter apart from 6 letters up");
  assert.ok(!sameWord("chair", "chain"), "short words match exactly");
  assert.ok(!sameWord("tables", "cables"), "a different first letter is a different word");
  assert.ok(!sameWord("aa", "aaa"));
  assert.ok(!sameWord("c920", "c922"), "model numbers match exactly");
  assert.ok(similarity("office chair", "office chain") < 0.75);
  assert.equal(distance("monobloc", "monoblock"), 1);
  assert.equal(distance("abc", "xyz", 1), 2, "stops early past the limit");
  assert.ok(similarity("AA batteries", "AAA batteries") < 0.75);
  assert.equal(findSimilar("Monobloc chair", groups(SAVED.searches))[0].group.search_id, "pspreview001");
});

test("saved searches group into versions, newest first", () => {
  const g = groups(SAVED.searches);
  assert.deepEqual(g.map((x) => x.search_id), ["pspreview001", "pspreview002"]);
  assert.deepEqual(g[0].versions.map((v) => v.record_id), ["recPreview1", "recPreview0"]);
  assert.equal(g[0].latest.record_id, "recPreview1");
  assert.equal(groups([]).length, 0);
});

test("NDJSON: lines split across chunks; the report or error is what the stream ended with", async () => {
  const [lines, rest] = parseLines('{"type":"start"}\n{"type":"ping"}\n{"type":"rep');
  assert.deepEqual(lines, [{ type: "start" }, { type: "ping" }]);
  assert.equal(rest, '{"type":"rep');
  const text = fixture("preview.ndjson").map((l) => JSON.stringify(l)).join("\n");
  const chunks = text.match(/[\s\S]{1,333}/g);
  const body = new ReadableStream({ pull(c) { if (chunks.length) c.enqueue(new TextEncoder().encode(chunks.shift())); else c.close(); } });
  const seen = [];
  const last = await readLines(body, (l) => seen.push(l.type));
  assert.equal(last.type, "report");
  assert.equal(seen[0], "start");
  assert.equal(seen.at(-1), "saved", "the save comes after the report");
  const cut = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"type":"start"}\n{"type":"activity","kind":"search"}\n')); c.close(); } });
  assert.equal(await readLines(cut), null, "a stream without a report or error was cut off");
});

test("this browser keeps only the timings and the draft", () => {
  for (const ms of [100000, 90000, 140000]) L.recordTiming("standard", ms);
  assert.equal(L.estimate("standard", 1), 100000);
  assert.equal(L.estimate("quick", 40000), 40000);
  L.saveDraft({ name: "Chair", details: "", depth: "quick" });
  assert.deepEqual(L.draft(), { name: "Chair", details: "", depth: "quick" });
  localStorage.setItem("suppliers.price.timings", "not json");
  assert.equal(L.estimate("standard", 5), 5, "a broken store reads as empty");
});

test("formats: links, photos, money, cost, time", () => {
  assert.equal(safeUrl("javascript:alert(1)"), "");
  assert.equal(safeUrl("data:text/html,x"), "");
  assert.equal(safeUrl(" https://a.ph/x "), "https://a.ph/x");
  assert.equal(safeImage("https://cdn.a.ph/p.jpg"), "https://cdn.a.ph/p.jpg");
  assert.equal(safeImage("http://cdn.a.ph/p.jpg"), "", "plain http photos aren't loaded");
  assert.equal(safeImage("data:image/svg+xml,%3Csvg%3E"), "data:image/svg+xml,%3Csvg%3E");
  assert.equal(safeImage("data:text/html,<b>x</b>"), "");
  assert.equal(safeImage("javascript:alert(1)"), "");
  assert.equal(money(1234.5, "PHP"), "PHP 1,234.50");
  assert.equal(money(null), "-");
  assert.equal(usd(0.6234), "US$0.62");
  assert.equal(usd(0.042), "US$0.042");
  assert.equal(duration(102000), "1m 42s");
  assert.equal(duration(45000), "45s");
  assert.equal(roughly(120000), "about 2 minutes");
  assert.equal(roughly(60000), "about 60 seconds");
  assert.equal(day("2026-11-23T02:00:00Z"), "Nov 23, 2026");
  assert.equal(dayTime("2026-11-23T02:00:00Z"), "Nov 23, 2026, 10:00 AM", "Manila time");
  assert.equal(dayTime("nope"), "");
});

test("service versions and failures read plainly", () => {
  assert.equal(versionAtLeast("0.7.0", "0.6.2"), true);
  assert.equal(versionAtLeast("0.1.0", "0.1.1"), false);
  assert.equal(incompatible({ version: "0.6.2" }, { min: "0.7.0" }), "v0.6.2, needs 0.7.0");
  assert.match(incompatible({ version: "0.7.0", cors: { allow_headers: ["Content-Type"] } }, { min: "0.7.0", headers: ["Authorization"] }), /doesn't allow Authorization/);
  assert.match(describe(new ServiceError("x", { code: "network" }), { local: true, host: "127.0.0.1:8003" }), /isn't answering at 127\.0\.0\.1:8003\. Start it/);
  assert.equal(describe(new ServiceError("x", { code: "busy", userMessage: "The service is busy." })), "The service is busy.");
  assert.match(describe(new ServiceError("x", { code: "cut_off" })), /connection closed/);
});

test("report text never goes into the page as HTML", () => {
  const dir = new URL("../js/", import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".js") && !["ui.js", "icons.js"].includes(n))) {
    const src = readFileSync(new URL(f, dir), "utf8");
    assert.ok(!/\.innerHTML\s*=|outerHTML\s*=|insertAdjacentHTML|document\.write\(/.test(src), `${f} writes HTML`);
  }
});

test("the made-up preview recordings have the real report shape", () => {
  for (const name of ["preview.ndjson", "preview-empty.ndjson"]) {
    const lines = fixture(name);
    const r = lines.find((l) => l.type === "report").report;
    assert.equal(r.schema, 1);
    assert.ok(Array.isArray(r.listings) && Array.isArray(r.suppliers) && r.meta && r.sources && r.price);
    assert.ok(r.listings.every((l) => /example\.ph|lazada\.com\.ph|shopee\.ph/.test(l.url)), "only made-up shops");
    assert.ok(r.listings.every((l) => !("evidence" in l.verification)), "no page text in what the page gets");
    assert.equal(lines.at(-1).type, "saved");
  }
  assert.equal(fixture("preview-error.ndjson").at(-1).type, "error");
  assert.ok(SAVED.searches.every((s) => SAVED.reports[s.record_id]), "every made-up saved search has its report");
});

test("rentals and purchases on the other side of the request are left out, but can be ticked in", () => {
  const base = { currency: "PHP", price: 30, comparable_price: 30, match: "close", page_date: "2025-01-01", verification: { status: "checked", via: "po" } };
  assert.equal(excludedReason({ ...base, mismatch: "rental" }, "PHP"), REASONS.rental);
  assert.equal(excludedReason({ ...base, mismatch: "purchase" }, "PHP"), REASONS.purchase);
  assert.equal(excludedReason({ ...base, mismatch: "" }, "PHP"), "");
  assert.ok(canInclude({ ...base, mismatch: "rental" }, "PHP"));
});
