/*
 * The landing form: what to price, any details, and how deep to search. Item or service, the
 * unit, new or used and the suppliers are the research's call; prices are in pesos, from sellers in
 * (or shipping to) the Philippines. It keeps what's typed in this tab (a reload or a cancelled run
 * never loses it), says in the hint why "Research price" isn't ready yet, and hands the request to
 * ctx.run(). Clear empties it, and so does a search once it's accepted.
 */
import { $, h } from "./ui.js";
import { PRICE as RULES } from "./config.js";
import { draft, saveDraft, estimate } from "./local.js";
import { roughly } from "./price-format.js";

const DEFAULTS = { name: "", details: "", depth: RULES.defaultDepth };

export function createForm(ctx) {
  const form = $("#checkForm");
  const el = { name: $("#name"), details: $("#details"), depth: $("#depth"), depthHint: $("#depthHint"), hint: $("#composeHint"), go: $("#goBtn") };
  for (const d of RULES.depths) el.depth.append(h("option", { value: d.id }, d.label));

  /** The request as the service takes it. */
  function values() {
    return { name: el.name.value.trim(), details: el.details.value.trim(), depth: el.depth.value || RULES.defaultDepth };
  }

  /** Put a request back in the form (a draft, or "Change the request" after a failure). */
  function fill(v = {}) {
    const x = { ...DEFAULTS, ...v };
    el.name.value = x.name || "";
    el.details.value = x.details || "";
    el.depth.value = RULES.depths.some((d) => d.id === x.depth) ? x.depth : RULES.defaultDepth;
    paint();
  }

  /** Why it can't run yet ("" when it can). */
  function problem() {
    return values().name.length < 2 ? "too short" : "";
  }

  function paint() {
    const d = RULES.depths.find((x) => x.id === el.depth.value) || RULES.depths[0];
    const usual = estimate(d.id, d.estimateMs);
    el.depthHint.textContent = `${d.hint} Usually ${roughly(usual)}, ${d.cost}.`;
    const why = problem();
    el.go.disabled = !!why || !!ctx.busy();
    el.hint.textContent = why ? "" : (ctx.busy() ? "A search is already running." : `Ready. Usually ${roughly(usual)}.`);
  }

  function persist() { saveDraft(values()); }

  for (const input of [el.name, el.details, el.depth]) {
    input.addEventListener("input", () => { paint(); persist(); });
    input.addEventListener("change", () => { paint(); persist(); });
  }
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    paint();
    if (el.go.disabled) { if (problem()) el.name.focus(); return; }
    ctx.run(values());
  });
  // Enter in the name field runs it (the textarea keeps Enter for new lines).
  el.name.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); form.requestSubmit(); } });

  /** Empty the form (Clear, or once a search is accepted) and forget the draft. */
  function clear() { fill(DEFAULTS); persist(); }
  $("#clearBtn").addEventListener("click", () => { clear(); el.name.focus(); });

  fill(draft() || DEFAULTS);
  return { values, fill, clear, paint, focus: () => el.name.focus() };
}
