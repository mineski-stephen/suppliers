# Changelog

Every change and version update of Suppliers, newest first. The version is
`APP.version` in `js/config.js`; the top bar shows it beside the name ("v1.0.0").

**Releasing a change:** bump `APP.version` (semver: patch for fixes, minor for
new features or behaviour, major when people must relearn something or old data
or links stop working), add an entry here with the same number and the date,
and say what changed in the team's words. `npm run check:shell` fails if the
two numbers differ.

## 1.6.5 · Nov 27, 2026

- Pricing search: the form's first field is now labelled **Item or service** (was "What to price").

## 1.6.4 · Nov 27, 2026

- Pricing search: the form empties once a search is accepted, ready for the next item. If the
  search fails, **Change the request** still puts it back.
- A **Clear** button beside **Research price** empties the form.
- "How deep" is now **Depth**, on the form and in the Update price dialog.

## 1.6.3 · Nov 27, 2026

- Pricing search: pressing **Research price** first asks "Use Anthropic credits?". The search uses
  up the company's Anthropic credits and may stop if the company runs out; it only starts after
  **Continue**. The Update price dialog says the same.

## 1.6.2 · Nov 27, 2026

- Market price is now called **Pricing search** (the top bar, the page titles, Settings and the README).
- Its form says what a search does in one line: it runs pricing research for an item and uses
  Mineski's Anthropic credits. The "Type what you want priced." hint is gone; the button still waits
  for a name.
- Saved searches no longer has a line under its title.

## 1.6.1 · Nov 27, 2026

- Market price's spacing fits Suppliers: the New search / Saved searches tabs have room under the
  top bar and sit in the same place on both views, and the Saved searches heading no longer leaves
  a gap below them.
- Opening Saved searches straight from a link no longer says they're unavailable while the price
  research service is still waking up: the list shows once it answers.

## 1.6.0 · Nov 27, 2026

- New: **Market price** in the top bar. Name an item or service and it finds today's market price
  in the Philippines from real listings, each checked against its page, with suppliers to contact
  and what Mineski paid before. Every search is saved for the team under **Saved searches**, with
  versions by date and a warning when something similar was already searched. This is the Price
  check demo, moved into Suppliers.
- New: **Check today's price** on a record and on a CE line item opens Market price with the item's
  name filled in (only the name: never the supplier or bank details).
- Settings has a **Saved searches table** card (is the table ready, add its missing columns) and
  shows the price research service under Connections.

## 1.5.4 · Nov 27, 2026

- Groundwork for Market price (Price check moving into Suppliers). Nothing changes on screen
  yet: the price research service's address, its rules and the saved searches table are set up,
  and the page may now talk to that service. It is only contacted once Market price arrives.

## 1.5.3 · Nov 13, 2026

- On a line item card, the project name and the category swap places: the project now sits at
  the bottom, where a purchase order card shows its project, and the category under the title.

## 1.5.2 · Nov 13, 2026

- Purchase-order searches now find every match too, not just the first 500. The status filter
  ("Approved" by default), the other filters, the counts on the tabs and the group totals now
  cover all of them (before, a broad search could show fewer approved orders than there are).
  The "Showing the best 500 matches" note is gone; the list still shows 100 at a time.

## 1.5.1 · Nov 13, 2026

- A Line Items search now finds every matching line, not just the first 500. The filters, the
  count beside the tab and the group totals now cover all of them (before, a broad search could
  undercount, and "Only lines in the final CE" only looked within those 500). The list still
  shows 100 at a time.

## 1.5.0 · Nov 13, 2026

- **The Line Items tab is ready at once.** CE line items are now saved in this browser like the
  purchase orders, so the next visit shows them straight away. Suppliers only downloads them again
  when the line item service has new ones; otherwise it just checks you may still see them.
  The saved copy includes costs and markups. It's deleted when you log out, by Clear local data,
  when someone else logs in here, and as soon as the service says you no longer have access.
- Line item cards now show the unit cost, the markup and the client price, instead of the
  quantity and the line cost (those are still in the line's details).
- **A line's "Where it's from" links to its CE in Google Sheets**: the project's "Internal CE
  (Sheet)" from the Universe, read as you. If the project has none there, or you can't open
  the Universe, the CE workbook's file name shows as before. The link is the project's current
  CE, which may be a later version than the one the line came from (see "Versions").

## 1.4.3 · Nov 13, 2026

- Shared design fixes: the top bar now lines up with the page content on pages long enough to scroll (it sat about 7px to the right).

## 1.4.2 · Nov 12, 2026

- Shared design fixes from the design language, found while reworking Appraisal:
  - a side panel taller than the window now scrolls by itself (before, its end could only be reached at the bottom of the page);
  - on phones, a top bar with two or more nav links hides the name and the session pill a little sooner, so the avatar stays on screen;
  - "Clear local data" in Settings is an outlined button (as a borderless one its label sat indented from the text above it);
  - `npm run check:shell` now fails if an id is used twice in `index.html`.

## 1.4.1 · Nov 12, 2026

- The CE line items now load at the same time as the procurement records instead of after
  them, so the Line Items tab is ready sooner.

## 1.4.0 · Nov 12, 2026

- **Filters and sorting for Line Items.** On the Line Items tab, the funnel button opens
  filters made for CE lines: only lines in the final CE (or only other versions), the
  project outcome (won, lost…), the category, and whether a purchase order was matched.
  Sort by price date, unit cost, line cost, markup or project code, and group by
  project, category or business unit, each group with its total line cost. The count
  beside the tab and the "Not shown" note follow the filters, and a shared link keeps them.
- The purchase-order filters are unchanged and stay separate: switching tabs switches
  the panel.

## 1.3.1 · Nov 12, 2026

- While the CE line items load, a spinner shows with the count ("Reading CE line items
  (4,000 of 12,155)…") on the status line and in the Line Items tab, and the refresh button
  spins until they're in.

## 1.3.0 · Nov 12, 2026

- **Line Items tab.** Beside Projects, a new tab searches the lines of past cost
  estimates (CEs) with the same search box and rules. Its count shows as you type;
  click it to see CE lines instead of purchase orders. Each line shows what it
  budgeted (quantity, unit cost, line cost, markup, client price), which project,
  CE and tab it comes from, whether it's in the final CE, and what was actually
  paid. Click a purchase order number in a line to search for it.
- The line items come from the CE line item service on Cloudflare, as you, and only
  for people who can open the procurement table. They stay in this tab's memory and
  are never saved in the browser. The tab doesn't show while Suppliers is on the
  backup connection service (Render), or when the line item service can't be
  reached; everything else works as before. Settings > Connections says which.
- Filters and sorting stay for purchase orders; they don't apply to Line Items.

## 1.2.0 · Nov 6, 2026

- **A backup connection service.** The Lark connection service now runs in two
  places: Cloudflare (used first, and it never sleeps, so "Waking up the
  connection…" should rarely appear) and Render (the backup). If one can't be
  reached, Suppliers switches to the other on its own, and Settings > Connections
  says when it's using the backup. Nothing to do on your side.
- Suppliers only reads, so a read that can't reach one connection service is
  simply asked again through the other.
- The connection service must be version 2.0.0 or newer; an older one shows as
  "Out of date" in Settings.

## 1.1.0 · Nov 5, 2026

- **One login for Suppliers, Fetch and Polaris.** Log in to any of them and you're
  logged in to all three in this browser, in every tab, with one timer (the time
  left in the top bar is the same everywhere). Opening another tool, a new tab or a
  shared search link no longer asks you to log in again. The login also stays when
  you close the tab, until it ends about 2 hours after you logged in.
- **Log out logs you out of all three** in this browser (you're still logged in to
  Lark itself). An open Suppliers tab shows the login screen at once and drops the
  saved copy of the records, as Log out here does.
- **Logging in again anywhere renews every tab:** the "Your login ends at…" warning
  closes and the timer starts over. If someone else logs in, the records read for
  the previous person are dropped and read again.
- If you were logged in before this update, you stay logged in.

## 1.0.0 · Nov 5, 2026

- Initial release.
