/* Pricing search's preview mode (moved from the Price check demo), for checking the price views
   without the service or an API key. Loaded by index.html after tests/preview-shim.js, only on
   127.0.0.1 / localhost with ?preview, so the made-up login and records are Suppliers' own.

   Only the price research service is answered here: GET / says it's awake, POST /research replays
   a MADE-UP recording from tests/price-fixtures/ (npm run preview:price), a line at a time, so the
   working screen's stages, activity and cost show, and the /searches routes answer from a made-up
   saved-searches list (tests/price-fixtures/preview-saved.json). Nothing is sent anywhere.

     ?preview               a finished search (open #/price)
     ?preview=price-slow    the same, slowly (the estimate runs out, so "Still working…" shows)
     ?preview=price-empty   a search that found nothing usable
     ?preview=price-error   a search that fails part-way
     ?preview=price-login   the service refuses the login (login_expired): the login screen follows */
(function () {
  "use strict";
  var realFetch = window.fetch.bind(window);
  var mode = (/[?&]preview=price-([a-z]+)/.exec(location.search) || [])[1] || "";
  var file = mode === "empty" ? "preview-empty.ndjson" : mode === "error" ? "preview-error.ndjson" : "preview.ndjson";
  var gap = mode === "slow" ? 1400 : 160;

  var json = function (obj, status) {
    return new Response(JSON.stringify(obj), { status: status || 200, headers: { "Content-Type": "application/json" } });
  };
  var later = function (value, ms) { return new Promise(function (resolve) { setTimeout(function () { resolve(value); }, ms || 150); }); };
  var info = { service: "price-research", version: "0.7.0", api: 1, runtime: "preview", configured: true,
    depths: [{ id: "quick", model: "claude-haiku-5-5" }, { id: "standard", model: "claude-sonnet-5-5" }, { id: "thorough", model: "claude-opus-5-5" }],
    searches: { available: true }, cors: { allow_headers: ["Content-Type", "Authorization"] }, login: { provider: "lark", required: true } };
  var store = null;   // the made-up saved searches, read once
  var loadStore = async function () {
    if (!store) store = await (await realFetch("tests/price-fixtures/preview-saved.json?v=" + Date.now())).json();
    return store;
  };

  window.fetch = async function (input, init) {
    var url = typeof input === "string" ? input : input.url;
    var method = ((init && init.method) || "GET").toUpperCase();
    // The price research service only (on Cloudflare, or a copy on this computer at port 8003):
    // everything else goes on to Suppliers' own preview shim.
    var u;
    try { u = new URL(url, location.href); } catch (e) { return realFetch(input, init); }
    var isPrice = /anthropic-price-service/.test(u.host) || u.port === "8003";
    if (!isPrice || !/^\/(research|searches(\/[\w-]+)?)?$/.test(u.pathname)) return realFetch(input, init);
    if (mode === "login" && u.pathname !== "/") {
      return later(json({ error: { code: "login_expired", message: "Your Lark login has ended. Log in again, then try again." } }, 401));
    }
    if (u.pathname === "/research") {
      var signal = init && init.signal;
      var text = await (await realFetch("tests/price-fixtures/" + file + "?v=" + Date.now())).text();
      var lines = text.split("\n").filter(Boolean);
      var enc = new TextEncoder();
      var i = 0;
      var body = new ReadableStream({
        pull: function (controller) {
          return new Promise(function (resolve) {
            setTimeout(function () {
              if (signal && signal.aborted) { controller.error(new DOMException("aborted", "AbortError")); resolve(); return; }
              if (i >= lines.length) { controller.close(); resolve(); return; }
              var line = lines[i++];
              if (i === 1) line = line.replace(/"estimate_ms":\d+/, '"estimate_ms":' + (mode === "slow" ? 9000 : 60000));
              controller.enqueue(enc.encode(line + "\n"));
              resolve();
            }, i === 0 ? 300 : gap);
          });
        },
      });
      return new Response(body, { status: 200, headers: { "Content-Type": "application/x-ndjson" } });
    }
    if (u.pathname.indexOf("/searches") === 0) {
      var s = await loadStore();
      if (u.pathname === "/searches/setup") return later(json({ table: { ready: true, missing: [], added: [], renamed: "" } }));
      if (u.pathname === "/searches" && method === "GET") return later(json({ searches: s.searches, count: s.searches.length }), 400);
      if (u.pathname === "/searches" && method === "POST") {
        var rec = Object.assign({}, s.searches[0], { record_id: "recPreviewAgain", created_at: new Date().toISOString() });
        return later(json({ search: rec }, 201));
      }
      var id = u.pathname.split("/")[2];
      var found = s.searches.filter(function (x) { return x.record_id === id; })[0];
      if (!found) return later(json({ error: { code: "not_found", message: "That saved search isn't in the table any more." } }, 404));
      if (method === "PATCH") return later(json({ search: Object.assign({}, found, { updated_at: new Date().toISOString() }) }));
      return later(json({ search: Object.assign({}, found, { report: s.reports[id] }) }), 300);
    }
    return later(json(info));
  };

})();
