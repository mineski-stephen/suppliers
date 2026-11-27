/*
 * The peek: a small floating card with the details behind a row (the design language's hover
 * peek, patterns.md). It shows when the pointer rests on the row's info button (after 100 ms),
 * stays while the pointer moves onto the card, and shows on keyboard focus of that button; on touch
 * screens a tap on the button toggles it. Escape, scrolling or a tap elsewhere closes it. One card
 * for the whole page, fixed to the viewport, so a table that scrolls sideways never clips it.
 *
 *   attachPeek(area, button, content)   area: what hovering shows it for (the info button itself);
 *                                       button: the info button (focus and tap); content(): the card's nodes
 */
import { h } from "./ui.js";

const SHOW_MS = 100, HIDE_MS = 140;
let card = null, owner = null, showTimer = 0, hideTimer = 0, seq = 0;

function ensureCard() {
  if (card) return card;
  card = h("div", { class: "popover peek", role: "tooltip", id: "peekCard", hidden: true });
  card.addEventListener("pointerenter", () => clearTimeout(hideTimer));
  card.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") hideSoon(); });
  document.body.append(card);
  return card;
}

function place(anchor) {
  const r = anchor.getBoundingClientRect();
  const c = card.getBoundingClientRect();
  const gap = 8;
  let top = r.bottom + gap;
  if (top + c.height > innerHeight - 8 && r.top - gap - c.height > 8) top = r.top - gap - c.height;
  const left = Math.max(8, Math.min(r.left, innerWidth - c.width - 8));
  card.style.top = `${Math.max(8, top)}px`;
  card.style.left = `${left}px`;
}

function show(target) {
  clearTimeout(showTimer);
  clearTimeout(hideTimer);
  ensureCard();
  if (owner && owner !== target) owner.button.removeAttribute("aria-describedby");
  owner = target;
  card.replaceChildren(...[].concat(target.content()).filter(Boolean));
  card.hidden = false;
  card.style.left = "-9999px";
  card.style.top = "0px";
  place(target.anchor);
  target.button.setAttribute("aria-describedby", card.id);
  target.button.setAttribute("aria-expanded", "true");
}

export function hidePeek() {
  clearTimeout(showTimer);
  clearTimeout(hideTimer);
  if (!card || card.hidden) return;
  card.hidden = true;
  if (owner) { owner.button.removeAttribute("aria-describedby"); owner.button.setAttribute("aria-expanded", "false"); }
  owner = null;
}
function hideSoon() { clearTimeout(hideTimer); hideTimer = setTimeout(hidePeek, HIDE_MS); }

/** Give a row's details a peek. Returns the button's id (for tests and labels). */
export function attachPeek(area, button, content) {
  const target = { anchor: area, button, content, id: ++seq };
  button.setAttribute("aria-expanded", "false");
  area.addEventListener("pointerenter", (e) => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(hideTimer);
    clearTimeout(showTimer);
    showTimer = setTimeout(() => show(target), owner && !card.hidden ? 0 : SHOW_MS);
  });
  area.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") { clearTimeout(showTimer); hideSoon(); } });
  button.addEventListener("focus", () => { if (button.matches(":focus-visible")) show(target); });
  button.addEventListener("blur", () => { if (owner === target) hideSoon(); });
  button.addEventListener("click", (e) => {
    e.preventDefault();
    if (owner === target && card && !card.hidden) hidePeek(); else show(target);
  });
  return target.id;
}

document.addEventListener("keydown", (e) => { if (e.key === "Escape") hidePeek(); });
document.addEventListener("pointerdown", (e) => {
  if (!card || card.hidden) return;
  if (card.contains(e.target) || (owner && (owner.anchor.contains(e.target) || owner.button.contains(e.target)))) return;
  hidePeek();
}, true);
window.addEventListener("scroll", hidePeek, true);
window.addEventListener("resize", hidePeek);
window.addEventListener("hashchange", hidePeek);
