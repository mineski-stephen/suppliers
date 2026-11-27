/* Writes Pricing search's ?preview recordings in tests/price-fixtures/ (npm run preview:price):
     preview.ndjson         a finished search: progress lines, the report, then "saved"
     preview-empty.ndjson   a search that found nothing usable
     preview-error.ndjson   a search that failed part-way
     preview-saved.json     the made-up saved searches (one with two versions) and their reports
   MADE-UP data only (example shops, invented prices, drawn pictures). The report is built by the
   service's own code (tech/anthropic-price-service/src), so its shape is exactly the real one. */
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { collectEvidence } from "../../tech/anthropic-price-service/src/evidence.js";
import { buildReport } from "../../tech/anthropic-price-service/src/report.js";
import { readInput } from "../../tech/anthropic-price-service/src/request.js";
import { createTally } from "../../tech/anthropic-price-service/src/cost.js";
import { cleanLine, markRentals } from "../../tech/anthropic-price-service/src/costings.js";
import { poLines } from "../../tech/anthropic-price-service/src/pos.js";
import { priceOf } from "../../tech/anthropic-price-service/src/stats.js";
import { slimReport } from "../../tech/anthropic-price-service/src/searches.js";

const OUT = fileURLToPath(new URL("../tests/price-fixtures/", import.meta.url));
const CALLER = { type: "code_execution_20260120", tool_id: "srvtoolu_code1" };
const SERVICE = { name: "price-research", version: "0.7.0", runtime: "node" };
/** A drawn stand-in for a product photo (a chair in a colour), so the photo column shows in preview. */
const picture = (bg, fg) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${bg}"/><path d="M20 14h24v22H20zM16 36h32v6H16zM20 42v12M44 42v12" stroke="${fg}" stroke-width="4" fill="none" stroke-linejoin="round"/></svg>`)}`;
const SHOPS = [
  // [url, seller, type, price text, price, page text or "" (search only), vat, photo]
  ["https://www.homeworks-example.ph/monoblock-chair-white", "HomeWorks (example)", "retailer", "₱1,195.00", 1195, "Monoblock Chair White with backrest ₱1,195.00 each. Delivery in 3-5 days.", "included", picture("#f3f4f6", "#9ca3af")],
  ["https://www.acehardware-example.ph/p/monoblock-chair", "ACE (example)", "retailer", "₱1,299.00", 1299, "Monoblock Chair, white. Now ₱1,299.00 (was ₱1,450.00). Call (02) 8123 4567.", "included", picture("#eef2ff", "#6366f1")],
  ["https://www.wilcon-example.ph/chairs/monoblock-4pack", "Wilcon (example)", "retailer", "₱4,320", 4320, "Monoblock chair 4-pack ₱4,320 VAT exclusive. Bulk orders welcome.", "excluded", "https://images.wilcon-example.ph/chair-4pack.jpg"],
  ["https://www.plasticware-example.ph/chairs", "Plasticware Trading (example)", "distributor", "₱780", 780, "Wholesale monoblock chairs from ₱780 per piece for 100 pieces and up. sales@plasticware-example.ph", "not_stated", picture("#ecfdf5", "#10b981")],
  ["https://www.lazada.com.ph/products/monoblock-chair-example-i1001.html", "ChairPH (example)", "marketplace_seller", "₱899", 899, "", "not_stated", ""],
  ["https://shopee.ph/monoblock-chair-example-i.22.33", "HomeBasics (example)", "marketplace_seller", "₱845", 845, "", "not_stated", ""],
  ["https://www.officewarehouse-example.ph/monoblock", "Office Warehouse (example)", "retailer", "₱1,050", 1050, "", "included", picture("#fff7ed", "#f97316")],
  ["https://www.designer-example.ph/sculpted-chair", "Designer Seats (example)", "retailer", "₱6,500.00", 6500, "Sculpted monoblock-style designer chair ₱6,500.00.", "included", picture("#fdf2f8", "#db2777")],
  ["https://www.made-up-example.ph/chair", "Unseen Shop (example)", "retailer", "₱500", 500, "", "not_stated", ""],
  ["https://www.surplus-example.ph/used-monoblock", "Surplus Corner (example)", "classified", "₱350", 350, "Used monoblock chairs, good condition, ₱350 each.", "not_stated", ""],
];

const input = { ...readInput({ name: "Monoblock chair", details: "white, plastic, with backrest", depth: "standard" }), search_id: "pspreview001" };
const blocks = [
  { type: "thinking", thinking: "", signature: "preview" },
  { type: "server_tool_use", id: "srvtoolu_code1", name: "code_execution", input: { code: "# made-up" } },
  { type: "server_tool_use", id: "srvtoolu_s1", name: "web_search", input: { query: "monoblock chair price philippines" }, caller: CALLER },
  { type: "web_search_tool_result", tool_use_id: "srvtoolu_s1", caller: CALLER, content: SHOPS.filter((s) => !s[0].includes("made-up")).map(([url, seller]) =>
    ({ type: "web_search_result", url, title: `Monoblock chair | ${seller}`, page_age: "2026-11-01", encrypted_content: "preview" })) },
];
SHOPS.forEach(([url, , , , , text], i) => {
  if (!text) return;
  blocks.push({ type: "server_tool_use", id: `srvtoolu_f${i}`, name: "web_fetch", input: { url }, caller: CALLER });
  blocks.push({ type: "web_fetch_tool_result", tool_use_id: `srvtoolu_f${i}`, caller: CALLER, content: { type: "web_fetch_result", url,
    retrieved_at: "2026-11-23T02:00:00Z", content: { type: "document", title: "Monoblock chair", source: { type: "text", media_type: "text/plain", data: text } } } });
});
blocks.push({ type: "server_tool_use", id: "srvtoolu_f99", name: "web_fetch", input: { url: SHOPS[5][0] }, caller: CALLER });
blocks.push({ type: "web_fetch_tool_result", tool_use_id: "srvtoolu_f99", caller: CALLER, content: { type: "web_fetch_tool_result_error", error_code: "url_not_accessible" } });
blocks.push({ type: "bash_code_execution_tool_result", tool_use_id: "srvtoolu_code1", content: { type: "bash_code_execution_result", return_code: 0, stderr: "",
  stdout: `EVIDENCE\t${SHOPS[4][0]}\t₱899\tWhite monoblock chair ₱899 2k sold\nEVIDENCE\t${SHOPS[5][0]}\t₱845\tMonoblock chair ₱845\n` } });

const listing = ([url, seller, seller_type, price_text, price, , vat], extra = {}) => ({ url, title: "Monoblock chair, white, with backrest", seller, seller_type,
  price_text, price, regular_price: 0, currency: "PHP", units_in_price: 1, price_basis: "per piece", vat, condition: "new", match: "exact",
  availability: "in_stock", page_date: "2026-11", notes: "", ...extra });
const raw = {
  interpreted: "White plastic monoblock chair with backrest",
  kind: "item",
  category: "Equipment & Furniture",
  unit: "piece",
  summary: "Most sellers ask PHP 800 to 1,300 per chair. Wholesalers go lower for 100 pieces or more; hardware chains are at the top of the range.",
  listings: [listing(SHOPS[0]), listing(SHOPS[1], { regular_price: 1450, notes: "Sale price; regular PHP 1,450." }),
    listing(SHOPS[2], { units_in_price: 4, price_basis: "per pack of 4", notes: "VAT exclusive." }),
    listing(SHOPS[3], { seller_type: "distributor", notes: "From 100 pieces; minimum order 100.", availability: "made_to_order" }),
    listing(SHOPS[4], { availability: "unknown", page_date: "" }), listing(SHOPS[5], { availability: "unknown", page_date: "" }),
    listing(SHOPS[6], { page_date: "2025-06" }), listing(SHOPS[7], { match: "close" }), listing(SHOPS[8]),
    listing(SHOPS[9], { condition: "used", title: "Used monoblock chair", notes: "Second hand; pickup in Quezon City." })],
  suppliers: [
    { name: "Plasticware Trading (example)", type: "distributor", website: "https://www.plasticware-example.ph", phone: "", email: "sales@plasticware-example.ph",
      city: "Valenzuela", offers: "Monoblock chairs wholesale, 100 pieces and up", source_url: SHOPS[3][0] },
    { name: "ACE (example)", type: "retailer", website: "https://www.acehardware-example.ph", phone: "(02) 8123 4567", email: "", city: "Manila",
      offers: "Monoblock chairs, store pickup or delivery", source_url: SHOPS[1][0] },
    { name: "Event Rentals (example)", type: "rental", website: "https://www.eventrentals-example.ph", phone: "0917 555 0100", email: "", city: "Quezon City",
      offers: "Rents monoblock chairs by the day", source_url: "https://www.eventrentals-example.ph/contact" },
  ],
  assumptions: ["Priced a standard adult chair with a backrest, not a stool."],
  warnings: ["Lazada and Shopee prices come from what the research read, not the shop pages themselves."],
};
const tally = createTally().add("claude-sonnet-5-5", { input_tokens: 61000, output_tokens: 9200, cache_read_input_tokens: 24000, server_tool_use: { web_search_requests: 6, web_fetch_requests: 6 } });
const run = { requests: 2, continuations: 1, models: ["claude-sonnet-5-5", "claude-sonnet-5-5"], ended: "submitted", tally };

// ---- past costings (MADE-UP CE lines and approved purchase requests) ---------------------------
const CE = [
  ["P9001", "Example Esports Cup (example)", "Example Client A", "Monoblock chair", "Monoblock chairs, white", 300, 1, "pcs", 285, 0.2, "2026-09-12", 1, 270],
  ["P9002", "Example Campus Tour (example)", "Example Client B", "Monoblock chair", "Monoblock chair with backrest", 150, 1, "pcs", 310, 0.15, "2026-05-03", 1, null],
  ["P9003", "Example Fan Meet (example)", "Example Client C", "Monoblock chair", "Chairs (monoblock), rent", 200, 2, "day", 35, 0.25, "2026-03-20", 1, 32],
  ["P9004", "Example LAN Party (example)", "Example Client A", "Monoblock chair", "Monoblock chair", 80, 1, "pcs", 299, 0.2, "2025-11-08", 0, null],
  ["P9005", "Example Expo Booth (example)", "Example Client D", "Monoblock chair", "Monoblock chairs for booth", 40, 1, "pcs", 350, 0.3, "2025-07-15", 1, 340],
].map(([project_code, project_name, client, item, particular, qty, frq, per, unit, markup, price_date, in_final, actualUnit]) => cleanLine({
  project_code, project_name, client, outcome: "won", item, particular, remarks: "", qty, frq, per, unit_price_php: unit, markup,
  client_price_php: unit * (1 + markup) * qty * frq, price_date, in_final, actual_php: actualUnit ? actualUnit * qty * frq : null, po_count: actualUnit ? 1 : 0,
  category: "Equipment & Furniture", is_package: 0 }));
// MADE-UP approved purchase requests, in the shape Lark's records/search returns them.
const PR = [
  ["PR-9101", "P9001", "Example Esports Cup (example)", "Monoblock chair, white", 300, 270, "Example Plastics Trading (example)", Date.UTC(2026, 8, 3)],
  ["PR-9087", "P9005", "Example Expo Booth (example)", "Monoblock chairs for booth", 40, 340, "Example Home Depot (example)", Date.UTC(2025, 6, 10)],
  ["PR-9120", "P9006", "Example Watch Party (example)", "Monoblock chair with backrest", 120, 295, "Example Plastics Trading (example)", Date.UTC(2026, 10, 2)],
  ["PR-9131", "P9007", "Example Fan Meet (example)", "Rental of monoblock chairs (3 days)", 50, 45, "Example Party Needs Rental (example)", Date.UTC(2026, 9, 20)],
].flatMap(([no, code, project, item, qty, price, supplier, when]) => poLines({ fields: { "Request No.": [{ text: no }], Status: "Approved",
  "Project Code": code, "Project Name": [{ text: project }], "Particulars_Item": [{ text: item }], "Particulars_Quantity": qty,
  "Particulars_Unit Price": price, "Particulars_Unit Price-Currency": "PHP", "Particulars_Price": qty * price,
  "Supplier Details_Supplier Name": [{ text: supplier }], "Completed at": when } }, ["monoblock", "chair"]))
  .sort((a, b) => b.date.localeCompare(a.date));
const past = markRentals({ available: true, reason: "", terms: ["monoblock", "chair"], lines: CE, ce_available: true, ce_reason: "", pos: PR, pos_available: true, pos_reason: "" }, input);

/** A finished report as the service streams it: photos in, the price worked out, slimmed. */
function finish(r, photos = []) {
  r.listings.forEach((l, i) => { l.image = photos[i] || ""; });
  r.price = priceOf(r);
  return slimReport(r);
}
const report = finish(buildReport({ input, raw, ev: collectEvidence(blocks), run, id: "rpreview1", createdAt: "2026-11-23T02:01:30.000Z",
  service: SERVICE, startedAt: Date.now() - 98000, costings: past }), SHOPS.map((s) => s[7]));
report.meta.duration_ms = 98000;

const progress = [
  { type: "start", id: "rpreview1", search_id: "pspreview001", model: "claude-sonnet-5-5", depth: "standard", caps: { searches: 8, fetches: 6 }, estimate_ms: 9000, max_run_usd: 2 },
  { type: "activity", kind: "costings", count: CE.length, pos: PR.length, available: true },
  { type: "activity", kind: "filter" },
  { type: "activity", kind: "search", query: "monoblock chair price philippines" },
  { type: "activity", kind: "search_done", results: 8, error: "" },
  { type: "activity", kind: "search", query: "monoblock chair wholesale manila" },
  { type: "activity", kind: "search_done", results: 7, error: "" },
  { type: "usage", cost_usd: 0.06, searches: 2, fetches: 0 },
  { type: "activity", kind: "fetch", url: SHOPS[0][0], host: "homeworks-example.ph" },
  { type: "activity", kind: "fetch_done", ok: true, host: "homeworks-example.ph", error: "" },
  { type: "activity", kind: "fetch", url: SHOPS[1][0], host: "acehardware-example.ph" },
  { type: "activity", kind: "fetch_done", ok: true, host: "acehardware-example.ph", error: "" },
  { type: "activity", kind: "fetch", url: SHOPS[5][0], host: "shopee.ph" },
  { type: "activity", kind: "fetch_done", ok: false, host: "shopee.ph", error: "url_not_accessible" },
  { type: "activity", kind: "search", query: "monoblock chair supplier philippines bulk" },
  { type: "activity", kind: "search_done", results: 6, error: "" },
  { type: "usage", cost_usd: 0.21, searches: 5, fetches: 3 },
  { type: "activity", kind: "fetch", url: SHOPS[3][0], host: "plasticware-example.ph" },
  { type: "activity", kind: "fetch_done", ok: true, host: "plasticware-example.ph", error: "" },
  { type: "activity", kind: "writing" },
  { type: "usage", cost_usd: report.meta.cost_usd.total, searches: 6, fetches: 6 },
  { type: "activity", kind: "checking" },
  { type: "activity", kind: "images" },
];
const light = (r, record_id, created_at, by) => ({ record_id, search_id: r.search_id, item: r.request.name, details: r.request.details, typical: r.price.typical,
  low: r.price.low, high: r.price.high, unit: r.unit, confidence: r.price.confidence, depth: r.request.depth, cost: r.meta.cost_usd.total, created_at, by,
  updated_at: created_at, updated_by: by });
const ME = { id: "ou_preview", name: "Preview Person" };
const saved = { type: "saved", saved: light(report, "recPreview1", "2026-11-23T02:01:40.000Z", ME), error: null };

// An older version of the same search (made-up prices a little lower), and a search that found nothing.
const olderRaw = { ...raw, summary: "Most sellers asked PHP 750 to 1,250 per chair two weeks ago.",
  listings: raw.listings.slice(0, 8).map((l) => ({ ...l, price: Math.round(l.price * 0.95), price_text: `₱${Math.round(l.price * 0.95).toLocaleString("en-US")}` })) };
const older = finish(buildReport({ input: { ...input, depth: "quick", model: "claude-haiku-5-5" }, raw: olderRaw, ev: collectEvidence(blocks), run, id: "rpreview0",
  createdAt: "2026-11-10T03:00:00.000Z", service: SERVICE, startedAt: Date.now() - 41000, costings: past }), SHOPS.map((s) => s[7]));
const empty = finish(buildReport({ input: { ...readInput({ name: "Flux capacitor, 1.21 gigawatts", depth: "quick" }), search_id: "pspreview002" },
  raw: { interpreted: "Flux capacitor (1.21 GW)", kind: "item", category: "Other", unit: "piece", summary: "", listings: [], suppliers: [], assumptions: [],
    warnings: ["No shop sells this: it's a film prop, not a product. Searched shops, distributors and marketplaces in the Philippines."] },
  ev: collectEvidence([]), run: { ...run, requests: 1, continuations: 0 }, id: "rpreview2", createdAt: "2026-11-18T02:05:00.000Z",
  service: SERVICE, startedAt: Date.now() - 31000 }));
const savedList = [saved.saved, light(older, "recPreview0", "2026-11-10T03:00:10.000Z", { id: "ou_example_ana", name: "Ana Example" }),
  light(empty, "recPreview2", "2026-11-18T02:05:10.000Z", { id: "ou_example_ben", name: "Ben Example" })];

const write = (name, lines) => writeFileSync(`${OUT}${name}`, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
mkdirSync(OUT, { recursive: true });
rmSync(`${OUT}preview-costings.ndjson`, { force: true });   // the past-costings-only search is gone (0.7.0)
write("preview.ndjson", [...progress, { type: "report", report }, saved]);
write("preview-empty.ndjson", [progress[0], progress[3], progress[4], { type: "activity", kind: "writing" }, { type: "activity", kind: "checking" },
  { type: "report", report: empty }, { type: "saved", saved: savedList[2], error: null }]);
write("preview-error.ndjson", [...progress.slice(0, 10), { type: "error", error: { code: "upstream_unavailable", message: "Claude is overloaded or the connection dropped. Try again in a minute." } }]);
writeFileSync(`${OUT}preview-saved.json`, `${JSON.stringify({ searches: savedList, reports: { recPreview1: report, recPreview0: older, recPreview2: empty } })}\n`);
console.log(`Wrote the preview recordings to ${OUT} (listings: ${report.listings.map((l) => l.verification.status).join(", ")}; typical ${report.price.typical})`);
