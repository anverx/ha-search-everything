# Search Everything for HA

One search box for your whole Home Assistant, the way websites have one: type a few letters and a
dropdown shows matching entities, automations, devices, dashboards, docs and pages, updating as you
type. Not part of Home Assistant itself; a custom integration.

![The search box in the top bar with live results](docs/screenshot.png)

## What it finds

| Label | What | Opens |
|---|---|---|
| page | sidebar pages: Overview, Energy, History, Settings, app (add-on) pages, each dashboard | the page |
| entity | names, entity IDs, area, device, current state | the entity's details |
| automation, script | names and **everything inside** them: entities used, conditions, message texts, templates | the editor |
| device, area, integration | names, model, manufacturer, area | the device / area / integration page |
| dashboard | every dashboard view: card titles, entities, short markdown | the view |
| docs | every markdown card with a heading, on any dashboard | the view it is on |

Several words must all match; word starts are enough (`heat pu`), small typos are forgiven
(`ventilaton`). Entity rows on the full results page also show which automations and scripts use
them.

## Using it

- **Top-bar box** on every page, left of the page's own icons. Results drop down while you type.
  `↓` / `↑` and `Enter` open a result; `Enter` with nothing picked opens the full results page.
- **`/search`**: the full results page, grouped by type. Not in the sidebar.
- **`/`** from anywhere (not while typing in a field) jumps into the box, or opens `/search` on
  pages without one.
- On phones the box is a magnifier icon that opens `/search`.

## Install

Until it is listed in the **Marketplace** catalog, add it as a custom repository:

1. **Settings → Marketplace → ⋮ → Custom repositories**: add
   `https://github.com/anverx/ha-search-everything`, type **Integration**. (Adding custom
   repositories needs the Marketplace connected to GitHub; it asks.)
2. Open **Search Everything for HA**, **Install**, and restart Home Assistant when asked.
3. **Settings → Devices & services → Add integration → Search Everything for HA.**

The icon shows only after installing: before that, the Marketplace takes icons from the brands
site, which carries only catalog entries.

Manual install: copy `custom_components/search_everything` into your `config/custom_components/`,
restart, then step 3.

<!-- ha-marketplace:exclude-start -->
Releases: https://github.com/anverx/ha-search-everything/releases
<!-- ha-marketplace:exclude-end -->

## Settings

Settings → Devices & services → Search Everything for HA → **Configure**:

- **Search box in the top bar of every page** (on by default). Off: only `/search` and the shortcut.
- **Keyboard shortcut**: one key, `/` by default; empty turns it off.

## Privacy and security

- The integration only serves a JavaScript file and these two settings. It stores nothing, reads
  nothing and sends nothing anywhere.
- The search index is built **in your browser** from your own logged-in connection, the same data
  the Home Assistant frontend already receives, and lives only in that browser tab.
- Users find only what Home Assistant lets them read. Automation and script contents, and the
  integration list, need an administrator; other users get names only.

## How it works, and its limits

- The index is built when you first search in a tab (about 1,700 items take under 0.2 s) and
  rebuilt after 10 minutes, or with ↻ on `/search`. Entity states are always live.
- Home Assistant has no official place for extra top-bar items, so the box is inserted into the
  page's existing top bar. It knows the bar types Home Assistant 2026.11 uses
  (`hui-root`, `ha-top-app-bar-fixed`, `ha-two-pane-top-app-bar-fixed`, `hass-subpage`,
  `hass-tabs-subpage`). If a future frontend changes them, the box may quietly disappear until an
  update; `/search` and the shortcut keep working.
- English only for now.

## Credits

Full-text search by [MiniSearch](https://github.com/lucaong/minisearch) (MIT), bundled; its licence is in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
