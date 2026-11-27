/*
 * The working screen while a search runs (feedback-and-states.md, "Long tasks"):
 *   - real stages, driven by what the service streams back: searching, reading pages, writing
 *     the report, checking prices. Stages only move forward; their counts keep growing.
 *   - a live list of what it's doing (the searches it ran, the sites it opened)
 *   - an honest estimate from this browser's past runs, then "Still working…" (never a countdown)
 *   - the time so far and the cost so far
 *   - Cancel, which keeps the request; on a failure the card says what happened and what to do.
 */
import { $, h, ic, fillIcons } from "./ui.js";
import { roughly, duration, usd, plural } from "./price-format.js";

const WEB_STAGES = [
  { id: "search", label: "Searching the web" },
  { id: "read", label: "Reading pages" },
  { id: "write", label: "Writing the report" },
  { id: "check", label: "Checking prices" },
];
const MAX_ACTIVITY = 7;
const FETCH_ERRORS = { url_not_accessible: "wouldn't open", url_not_allowed: "isn't allowed", too_many_requests: "was busy",
  unsupported_content_type: "isn't a page it can read", url_not_in_prior_context: "wasn't in the results" };

export function createWorking() {
  const el = { box: $("#bigLoader"), title: $("#stageLabel"), sub: $("#stageSub"), what: $("#workingWhat"), stages: $("#stages"),
    activity: $("#activity"), tally: $("#runTally"), cancel: $("#cancelBtn"), retry: $("#retryBtn"), edit: $("#editBtn"), icon: $("#loaderIcon") };
  let run = null;
  const setIcon = (name) => { el.icon.dataset.icon = name; fillIcons(el.icon.parentElement); };

  function paintStages() {
    el.stages.replaceChildren(...run.stages.map((s, i) => {
      const state = i < run.stage ? "done" : i === run.stage ? "current" : "";
      const n = s.id === "search" ? run.searches : s.id === "read" ? run.pages : null;
      return h("li", { class: state || null, "data-stage": s.id },
        state === "done" ? ic("check") : state === "current" ? h("span", { class: "spinner", "aria-hidden": "true" }) : h("span", { class: "slot" }),
        s.label, n ? h("span", { class: "n" }, String(n)) : null);
    }));
    el.title.textContent = `${run.stages[run.stage].label}…`;
  }
  function paintTally() {
    const parts = [duration(Date.now() - run.started)];
    if (run.searches) parts.push(plural(run.searches, "search", "searches"));
    if (run.pages) parts.push(plural(run.pages, "page") + " opened");
    if (run.cost) parts.push(`${usd(run.cost)} so far`);
    el.tally.textContent = parts.join(" · ");
  }
  function paintSub() {
    const over = Date.now() - run.started > run.estimate + 10000;
    el.sub.textContent = !over ? `Usually ${roughly(run.estimate)}.`
      : "Still working. Thorough searches and services can take a few minutes more.";
  }
  const advance = (id) => {
    const i = run.stages.findIndex((s) => s.id === id);
    if (i > run.stage) run.stage = i;
  };
  function note(text, cls = "") {
    el.activity.prepend(h("li", { class: cls || null }, text));
    while (el.activity.children.length > MAX_ACTIVITY) el.activity.lastElementChild.remove();
  }

  return {
    /** A new run: input is the request, estimateMs the usual time here. */
    start(input, estimateMs) {
      this.stop();
      run = { started: Date.now(), estimate: estimateMs, stage: 0, searches: 0, pages: 0, cost: 0, filtering: false, stages: WEB_STAGES };
      el.box.classList.remove("is-error");
      setIcon("search");
      el.what.textContent = `${input.name}${input.details ? ` (${input.details.slice(0, 80)})` : ""}`;
      el.activity.replaceChildren();
      el.cancel.hidden = false;
      el.retry.hidden = true;
      el.edit.hidden = true;
      paintStages();
      paintSub();
      paintTally();
      run.timer = setInterval(() => { paintSub(); paintTally(); }, 1000);
    },

    /** One line from the service's stream. */
    line(l) {
      if (!run || !l) return;
      if (l.type === "start" && l.estimate_ms && window.MINESKI_PREVIEW) run.estimate = l.estimate_ms;
      if (l.type === "usage") { run.cost = Number(l.cost_usd) || run.cost; paintTally(); return; }
      if (l.type !== "activity") return;
      switch (l.kind) {
        case "search": advance("search"); run.searches++; run.filtering = false; note(`Searched for “${l.query}”`); break;
        case "search_done": if (l.error) note(`A search failed (${l.error})`, "is-warn"); break;
        case "fetch": advance("read"); run.filtering = false; note(`Opening ${l.host || "a page"}`); break;
        case "fetch_done":
          if (l.ok) run.pages++;
          else note(`${l.host || "A page"} ${FETCH_ERRORS[l.error] || "couldn't be read"}`, "is-warn");
          break;
        case "filter": if (!run.filtering) { run.filtering = true; note("Sorting through the results"); } break;
        case "writing": advance("write"); note("Writing the report"); break;
        case "checking": advance("check"); note("Checking each price against its page"); break;
        case "images": advance("check"); note("Finding product photos"); break;
        case "costings":
          if (l.available === false) break;
          note(l.count || l.pos ? [l.pos ? plural(l.pos, "past purchase") : "", l.count ? plural(l.count, "past CE line") : ""].filter(Boolean).join(" and ") + " found"
            : "No past purchases or CE lines match", l.count || l.pos ? "" : "is-warn");
          break;
        case "wrap_up": note("Asked it to wrap up: it reached its limit", "is-warn"); break;
        case "retry": note("The connection dropped. Trying once more", "is-warn"); break;
        default: return;
      }
      paintStages();
      paintTally();
    },

    /** The run failed: the card becomes the error, with what to do next. */
    fail(message, { onRetry, onEdit }) {
      if (!run) run = { started: Date.now(), estimate: 0, stage: 0, searches: 0, pages: 0, cost: 0, stages: WEB_STAGES };
      clearInterval(run.timer);
      el.box.classList.add("is-error");
      setIcon("alert");
      el.title.textContent = "The search didn't finish";
      el.sub.textContent = message;
      el.stages.replaceChildren();
      el.cancel.hidden = true;
      el.retry.hidden = false;
      el.edit.hidden = false;
      el.retry.onclick = onRetry;
      el.edit.onclick = onEdit;
      paintTally();
      if (run.cost) el.tally.textContent += ". Nothing more is spent unless you try again.";
      el.retry.focus();
    },

    /** The cost so far (for the Cancel message). */
    spent: () => (run ? run.cost : 0),
    stop() { if (run) clearInterval(run.timer); },
  };
}
