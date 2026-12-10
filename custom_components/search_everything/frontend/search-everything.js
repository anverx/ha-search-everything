// Search Everything for HA: one search box over entities, devices, areas, integrations, sidebar pages,
// automations and scripts (their whole config), dashboards (titles, entities, markdown) and every
// markdown section on any dashboard. Three ways in:
//   - <search-everything-box> in the top bar of every page, left of the icons: results drop down while typing
//   - the hidden /search page (search-everything-panel): the full list
//   - "/" (configurable) from anywhere: focuses the top-bar box, or opens /search where there is none
//
// Loaded on every page by the integration (frontend extra module) and as the /search panel's module;
// the guards make the second load harmless. The index is built in the browser on first use, from the
// user's own logged-in connection: nothing leaves HA, and a user only finds what HA lets them read
// (automation/script contents and integrations need an admin; others get names only).
import MiniSearch from './minisearch-7.2.0.js';

const SEARCH_PATH = '/search';
const MAX_AGE = 10 * 60 * 1000;

// chip: short label + colour for the dropdown (colour-mixed with the card, so it works in dark mode)
const TYPES = {
  entity: { label: 'Entities', chip: 'entity', color: '#1e88e5', icon: 'mdi:shape-outline' },
  automation: { label: 'Automations', chip: 'automation', color: '#ef6c00', icon: 'mdi:robot' },
  script: { label: 'Scripts', chip: 'script', color: '#8d6e63', icon: 'mdi:script-text' },
  doc: { label: 'Docs', chip: 'docs', color: '#8e24aa', icon: 'mdi:file-document-outline' },
  device: { label: 'Devices', chip: 'device', color: '#00897b', icon: 'mdi:devices' },
  integration: { label: 'Integrations', chip: 'integration', color: '#e53935', icon: 'mdi:puzzle' },
  area: { label: 'Areas', chip: 'area', color: '#43a047', icon: 'mdi:sofa' },
  page: { label: 'Pages', chip: 'page', color: '#546e7a', icon: 'mdi:application-outline' },
  view: { label: 'Dashboards', chip: 'dashboard', color: '#5c6bc0', icon: 'mdi:view-dashboard' },
};
const chip = (type) => `<span class="chip" style="--c:${TYPES[type].color}">${TYPES[type].chip}</span>`;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const getHass = () => document.querySelector('home-assistant')?.hass;

function navigate(path) {
  history.pushState(null, '', path);
  window.dispatchEvent(new CustomEvent('location-changed', { detail: { replace: false } }));
}

// all string leaves of a config object (entity ids, aliases, messages, templates)
function strings(o, out = []) {
  if (typeof o === 'string') out.push(o);
  else if (Array.isArray(o)) o.forEach((x) => strings(x, out));
  else if (o && typeof o === 'object') Object.values(o).forEach((x) => strings(x, out));
  return out;
}
const stripRaw = (s) => s.replace(/\{%\s*-?\s*(end)?raw\s*-?\s*%\}/g, '');
function cards(c, out = []) {
  if (!c || typeof c !== 'object') return out;
  out.push(c);
  for (const k of ['cards', 'elements']) if (Array.isArray(c[k])) c[k].forEach((x) => cards(x, out));
  if (c.card) cards(c.card, out);
  return out;
}

// ---------------------------------------------------------------- the shared index (one per tab)
const Index = {
  ms: null, docs: null, built: 0, building: null, info: '',

  async ensure(force = false) {
    if (this.building) return this.building;
    if (this.ms && !force && Date.now() - this.built < MAX_AGE) return;
    this.building = this._build().finally(() => (this.building = null));
    return this.building;
  },

  async _build() {
    const h = getHass();
    if (!h) return;
    const t0 = performance.now();
    const ws = (m) => h.callWS(m).catch(() => null);
    const docs = [];
    const areaName = (id) => (id && h.areas?.[id]?.name) || '';

    for (const [id, st] of Object.entries(h.states)) {
      if (id.startsWith('automation.') || id.startsWith('script.')) continue; // their own result type below
      const reg = h.entities?.[id] || {};
      const dev = reg.device_id ? h.devices?.[reg.device_id] : null;
      const area = areaName(reg.area_id || dev?.area_id);
      docs.push({
        id: 'e:' + id, type: 'entity', title: st.attributes.friendly_name || id, key: id,
        text: [area, dev ? dev.name_by_user || dev.name : '', st.attributes.device_class, st.attributes.unit_of_measurement].filter(Boolean).join(' '),
        meta: [id, area].filter(Boolean).join(' · '), entity: id,
      });
    }
    for (const d of Object.values(h.devices || {})) {
      const name = d.name_by_user || d.name;
      if (!name) continue;
      const meta = [d.manufacturer, d.model, areaName(d.area_id)].filter(Boolean).join(' · ');
      docs.push({ id: 'd:' + d.id, type: 'device', title: name, key: d.name || '', text: meta, meta, path: '/config/devices/device/' + d.id });
    }
    for (const a of Object.values(h.areas || {})) {
      docs.push({ id: 'a:' + a.area_id, type: 'area', title: a.name, key: a.area_id, text: (a.aliases || []).join(' '), meta: 'Area', path: '/config/areas/area/' + a.area_id });
    }

    // sidebar pages: Overview (the Home panel), Energy, History, Settings, add-on pages, each dashboard
    for (const pn of Object.values(h.panels || {})) {
      const title = (pn.title && h.localize(`panel.${pn.title}`)) || pn.title;
      if (!title || ['notfound', '_my_redirect', 'search'].includes(pn.url_path)) continue;
      docs.push({
        id: 'p:' + pn.url_path, type: 'page', title, key: pn.url_path,
        text: [pn.component_name === 'app' ? 'add-on app' : pn.component_name, pn.component_name === 'lovelace' ? 'dashboard' : ''].join(' '),
        meta: '/' + pn.url_path, path: '/' + pn.url_path, icon: pn.icon,
      });
    }

    const entries = (await ws({ type: 'config_entries/get' })) || [];
    for (const c of entries) {
      docs.push({
        id: 'i:' + c.entry_id, type: 'integration', title: c.title || c.domain, key: c.domain,
        text: [c.domain, c.source, c.state].filter(Boolean).join(' '),
        meta: [c.domain, c.state !== 'loaded' ? c.state : '', c.disabled_by ? 'disabled' : ''].filter(Boolean).join(' · '),
        path: `/config/integrations/integration/${c.domain}`,
      });
    }

    const autos = Object.keys(h.states).filter((e) => e.startsWith('automation.') || e.startsWith('script.'));
    const cfgs = await Promise.all(autos.map((e) => ws({ type: e.startsWith('automation.') ? 'automation/config' : 'script/config', entity_id: e })));
    autos.forEach((e, i) => {
      const cfg = cfgs[i]?.config;
      const st = h.states[e];
      const isAuto = e.startsWith('automation.');
      const uid = st.attributes.id;
      if (isAuto && !uid) return; // YAML-only, no editor page
      docs.push({
        id: 'c:' + e, type: isAuto ? 'automation' : 'script', title: st.attributes.friendly_name || e, key: e,
        text: cfg ? [cfg.description || '', ...strings({ ...cfg, alias: undefined, description: undefined })].join(' \n ') : '',
        meta: e + (cfg?.description ? ' · ' + cfg.description : ''),
        path: isAuto ? '/config/automation/edit/' + uid : '/config/script/edit/' + e.slice(7), entity: e, snippet: true,
      });
    });

    const boards = (await ws({ type: 'lovelace/dashboards/list' })) || [];
    const list = [{ url_path: null, title: 'Default dashboard' }, ...boards];
    const configs = await Promise.all(list.map((b) => ws(b.url_path ? { type: 'lovelace/config', url_path: b.url_path } : { type: 'lovelace/config' })));
    list.forEach((b, i) => {
      const cfg = configs[i];
      if (!cfg?.views) return;
      const base = '/' + (b.url_path || 'lovelace');
      cfg.views.forEach((v, vi) => {
        const vpath = `${base}/${v.path ?? vi}`;
        const all = [...(v.cards || []), ...(v.sections || []).flatMap((s) => s.cards || []), ...(v.badges || [])].flatMap((c) => cards(c));
        // markdown cards with a heading are sections of their own ("doc" results); the rest of the
        // view (titles, entities, short markdown) is one "dashboard" result
        const rest = [];
        all.forEach((c, ci) => {
          const md = c.type === 'markdown' && typeof c.content === 'string' ? stripRaw(c.content) : null;
          const head = md && (md.match(/^#{1,3} +(.+)$/m) || [])[1];
          if (!head) return rest.push(c);
          docs.push({
            id: `doc:${vpath}:${ci}`, type: 'doc', title: `${v.title || b.title} › ${head.replace(/[*`]/g, '')}`,
            key: '', text: md, meta: `${b.title || b.url_path} · ${v.title || vpath}`, path: vpath, snippet: true,
          });
        });
        const text = rest.flatMap((c) => [c.title, c.name, c.entity, typeof c.content === 'string' ? stripRaw(c.content) : '',
          ...(Array.isArray(c.entities) ? c.entities.map((x) => (typeof x === 'string' ? x : x?.entity || x?.name || '')) : [])]).filter(Boolean);
        docs.push({ id: `v:${vpath}`, type: 'view', title: `${b.title || b.url_path} › ${v.title || v.path || vi}`, key: vpath, text: text.join(' \n '), meta: vpath, path: vpath, snippet: true });
      });
    });

    const ms = new MiniSearch({
      fields: ['title', 'key', 'text'], storeFields: [],
      searchOptions: { boost: { title: 4, key: 2 }, boostDocument: (id) => (id.startsWith('p:') ? 2 : 1), prefix: true, fuzzy: (t) => (t.length > 4 ? 0.2 : false), combineWith: 'AND' },
    });
    ms.addAll(docs);
    this.ms = ms;
    this.docs = new Map(docs.map((d) => [d.id, d]));
    this.built = Date.now();
    this.info = `${docs.length} items indexed in ${Math.round(performance.now() - t0)} ms`;
  },

  search(q) {
    if (!this.ms || !q.trim()) return { hits: [], terms: [] };
    const res = this.ms.search(q.trim());
    return { hits: res.map((r) => this.docs.get(r.id)), terms: [...new Set(res.flatMap((r) => r.terms))] };
  },
};

// ---------------------------------------------------------------- shared rendering helpers
function mark(s, terms) {
  let out = esc(s);
  for (const t of terms) {
    if (t.length < 2) continue;
    out = out.replace(new RegExp('(' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi'), '<mark>$1</mark>');
  }
  return out;
}

// the window where the most query words occur together (not just the first hit, often the heading)
function snippet(text, terms, len = 200) {
  const low = text.toLowerCase();
  const ts = terms.map((t) => t.toLowerCase()).filter((t) => t.length > 1);
  let best = -1, bestScore = 0;
  for (const t of ts) {
    for (let i = low.indexOf(t), n = 0; i >= 0 && n < 200; i = low.indexOf(t, i + 1), n++) {
      const win = low.slice(Math.max(0, i - 100), i + 100);
      const score = ts.filter((x) => win.includes(x)).length + (i > 120 ? 0.5 : 0);
      if (score > bestScore) { bestScore = score; best = i; }
    }
  }
  if (best < 0) return '';
  const from = Math.max(0, best - Math.round(len * 0.35));
  const s = text.slice(from, from + len).replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').replace(/[*`#|]+/g, ' ');
  return (from ? '…' : '') + mark(s, terms) + '…';
}

function stateText(h, id) {
  const s = h.states[id];
  if (!s) return '';
  return h.formatEntityState ? h.formatEntityState(s) : s.state;
}

function openResult(d, fromEl) {
  if (d.type === 'entity') {
    fromEl.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId: d.entity }, bubbles: true, composed: true }));
  } else {
    navigate(d.path);
  }
}

const RESULT_CSS = `
  mark { background: color-mix(in srgb, var(--primary-color) 30%, transparent); color: inherit; border-radius: 2px; }
  .r { display: block; padding: 7px 10px; border-radius: 8px; cursor: pointer; color: var(--primary-text-color); }
  .r:hover, .r.sel { background: var(--secondary-background-color); }
  .t { font-weight: 500; }
  .m { color: var(--secondary-text-color); font-size: .85em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .s { color: var(--secondary-text-color); font-size: .85em; margin-top: 2px; }
  .st { float: right; color: var(--primary-text-color); font-size: .9em; margin-left: 8px; }
  .chip { display: inline-block; font-size: 10.5px; font-weight: 500; line-height: 1; padding: 3px 6px 3px; border-radius: 9px;
    margin-right: 6px; vertical-align: 1px; color: color-mix(in srgb, var(--c) 80%, var(--primary-text-color));
    background: color-mix(in srgb, var(--c) 16%, transparent); white-space: nowrap; }
`;

// ---------------------------------------------------------------- the /search page (a panel)
class SearchEverythingPanel extends HTMLElement {
  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (first) {
      this._render();
      this._build(false);
    }
    if (this._menu) this._menu.hass = hass;
  }

  set narrow(narrow) {
    this._narrow = narrow;
    if (this._menu) this._menu.narrow = narrow;
  }

  set panel(_p) {}

  set route(_r) {}

  connectedCallback() {
    if (!this._input) return;
    const q = new URLSearchParams(location.search).get('q');
    if (q !== null && q !== this._input.value) {
      this._input.value = q;
      this._search();
    }
    setTimeout(() => this._input.focus(), 50);
  }

  _render() {
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `
<style>
  :host { display: block; background: var(--primary-background-color); min-height: 100vh; }
  .toolbar { display: flex; align-items: center; height: var(--header-height, 56px); padding: 0 12px; gap: 8px;
    background: var(--app-header-background-color); color: var(--app-header-text-color, var(--primary-text-color));
    border-bottom: var(--app-header-border-bottom, none); font-size: 20px; box-sizing: border-box; }
  .page { max-width: 960px; margin: 0 auto; padding: 16px; }
  ha-card { padding: 16px; }
  .bar { display: flex; gap: 8px; align-items: center; }
  input { flex: 1; font: inherit; font-size: 1.15em; padding: 10px 12px; border-radius: 8px;
    border: 1px solid var(--divider-color); background: var(--card-background-color); color: var(--primary-text-color); }
  input:focus { outline: 2px solid var(--primary-color); border-color: transparent; }
  button { font: inherit; background: none; border: 1px solid var(--divider-color); border-radius: 8px;
    color: var(--secondary-text-color); padding: 8px 10px; cursor: pointer; }
  .status { color: var(--secondary-text-color); font-size: .85em; margin: 6px 2px 0; min-height: 1.2em; }
  h3 { margin: 18px 0 4px; font-size: .8em; text-transform: uppercase; letter-spacing: .05em;
    color: var(--secondary-text-color); display: flex; gap: 6px; align-items: center; }
  h3 ha-icon { --mdc-icon-size: 16px; }
  ${RESULT_CSS}
  .r.sel { outline: 1px solid var(--primary-color); }
  .used { font-size: .8em; color: var(--secondary-text-color); margin-top: 2px; }
  .used a { color: var(--primary-color); cursor: pointer; }
  .more { font-size: .85em; color: var(--primary-color); cursor: pointer; padding: 4px 10px; }
  .hint { color: var(--secondary-text-color); font-size: .85em; margin-top: 12px; line-height: 1.5; }
  kbd { border: 1px solid var(--divider-color); border-radius: 4px; padding: 0 4px; font-size: .9em; }
</style>
<div class="toolbar"><ha-menu-button></ha-menu-button><div>Search</div></div>
<div class="page"><ha-card>
  <div class="bar">
    <input type="search" placeholder="Search entities, automations, docs, dashboards…" autocomplete="off" spellcheck="false">
    <button title="Rebuild the index (re-read automations, dashboards, docs)">↻</button>
  </div>
  <div class="status"></div>
  <div class="res"></div>
</ha-card></div>`;
    this._menu = root.querySelector('ha-menu-button');
    this._menu.hass = this._hass;
    this._menu.narrow = this._narrow;
    this._input = root.querySelector('input');
    this._status = root.querySelector('.status');
    this._res = root.querySelector('.res');
    this._expanded = new Set();
    this._related = new Map();
    root.querySelector('button').addEventListener('click', () => this._build(true));
    // a new ?q= from the header box while this page is already open
    window.addEventListener('location-changed', () => setTimeout(() => this.isConnected && this.connectedCallback(), 50));
    this._input.addEventListener('input', () => {
      clearTimeout(this._t);
      this._t = setTimeout(() => this._search(), 80);
    });
    this._input.addEventListener('keydown', (e) => this._key(e));
    this._res.addEventListener('click', (e) => this._click(e));
    const q = new URLSearchParams(location.search).get('q');
    if (q) this._input.value = q;
    setTimeout(() => this._input.focus(), 50);
  }

  async _build(force) {
    this._status.textContent = 'Building the index…';
    await Index.ensure(force);
    this._search();
  }

  _search() {
    const q = this._input.value.trim();
    this._sel = 0;
    if (!Index.ms) return;
    if (!q) {
      this._flat = [];
      this._res.innerHTML = `<div class="hint">Type to search. Several words must all match; word starts are enough
        ("heat pu"), small typos are forgiven ("ventilaton"). Results open with a click or <kbd>Enter</kbd>.
        <kbd>${esc(SETTINGS.shortcut)}</kbd> jumps to the search box in the top bar of any page.</div>`;
      this._status.textContent = Index.info;
      return;
    }
    const { hits, terms } = Index.search(q);
    this._terms = terms;
    const groups = {};
    for (const d of hits) (groups[d.type] ||= []).push(d);
    this._flat = [];
    let html = '';
    for (const type of Object.keys(groups)) { // best hit first, so groups come in order of their best hit
      const items = groups[type];
      const shown = this._expanded.has(type) ? items : items.slice(0, 8);
      html += `<h3><ha-icon icon="${TYPES[type].icon}"></ha-icon>${TYPES[type].label} (${items.length})</h3>`;
      for (const d of shown) html += this._row(d, this._flat.push(d) - 1);
      if (shown.length < items.length) html += `<div class="more" data-more="${type}">show all ${items.length}</div>`;
    }
    this._res.innerHTML = html || '<div class="hint">Nothing found.</div>';
    this._status.textContent = `${hits.length} results · ${Index.info}`;
    this._highlight();
    this._loadRelated();
  }

  _row(d, i) {
    const st = d.type === 'entity' ? `<span class="st">${esc(stateText(this._hass, d.entity))}</span>` : '';
    const sn = d.snippet ? snippet(d.text, this._terms) : '';
    const used = d.type === 'entity' ? `<div class="used" data-used="${esc(d.entity)}"></div>` : '';
    return `<div class="r" data-i="${i}">${st}<div class="t">${mark(d.title, this._terms)}</div>
      <div class="m">${mark(d.meta || '', this._terms)}</div>${sn ? `<div class="s">${sn}</div>` : ''}${used}</div>`;
  }

  // "used in": HA's search integration, for the entity rows on screen (cached per entity)
  _loadRelated() {
    for (const el of this._res.querySelectorAll('[data-used]')) {
      const id = el.dataset.used;
      if (!this._related.has(id)) this._related.set(id, this._hass.callWS({ type: 'search/related', item_type: 'entity', item_id: id }).catch(() => null));
      this._related.get(id).then((r) => {
        if (!r || !el.isConnected) return;
        const items = [...(r.automation || []), ...(r.script || [])].filter((e) => e !== id);
        if (!items.length) return;
        el.innerHTML = 'used in: ' + items.slice(0, 6).map((e) => `<a data-go="c:${esc(e)}">${esc(this._hass.states[e]?.attributes.friendly_name || e)}</a>`).join(', ') + (items.length > 6 ? ` +${items.length - 6}` : '');
      });
    }
  }

  _highlight() {
    this._res.querySelectorAll('.r').forEach((el) => el.classList.toggle('sel', +el.dataset.i === this._sel));
    this._res.querySelector('.r.sel')?.scrollIntoView({ block: 'nearest' });
  }

  _key(e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = this._flat?.length || 0;
      if (!n) return;
      this._sel = (this._sel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      this._highlight();
    } else if (e.key === 'Enter') {
      const d = this._flat?.[this._sel];
      if (d) this._open(d);
    } else if (e.key === 'Escape') {
      this._input.value = '';
      this._search();
    }
  }

  _click(e) {
    const go = e.target.closest('[data-go]');
    if (go) {
      e.stopPropagation();
      const d = Index.docs.get(go.dataset.go);
      if (d) this._open(d);
      return;
    }
    const more = e.target.closest('[data-more]');
    if (more) {
      this._expanded.add(more.dataset.more);
      this._search();
      return;
    }
    const r = e.target.closest('.r');
    if (r) this._open(this._flat[+r.dataset.i]);
  }

  _open(d) {
    // keep the query in the URL, so Back returns to the same results
    const q = this._input.value.trim();
    history.replaceState(history.state, '', SEARCH_PATH + (q ? '?q=' + encodeURIComponent(q) : ''));
    openResult(d, this);
  }
}

// ---------------------------------------------------------------- the top-bar box + dropdown
class SearchEverythingBox extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `
<style>
  :host { display: flex; align-items: center; margin: 0 4px 0 8px; }
  .wrap { position: relative; display: flex; align-items: center; }
  ha-icon.lead { position: absolute; left: 8px; --mdc-icon-size: 18px; color: var(--sidebar-icon-color, var(--secondary-text-color)); pointer-events: none; }
  input { width: 200px; font: inherit; font-size: 14px; padding: 6px 28px 6px 32px; border-radius: 18px;
    border: 1px solid var(--divider-color); color: var(--primary-text-color);
    background: var(--secondary-background-color); transition: width .15s; }
  input:focus { outline: none; border-color: var(--primary-color); width: 280px; background: var(--card-background-color); }
  kbd.k { position: absolute; right: 9px; font-size: 11px; color: var(--secondary-text-color);
    border: 1px solid var(--divider-color); border-radius: 4px; padding: 0 4px; pointer-events: none; }
  input:focus ~ kbd.k, input:not(:placeholder-shown) ~ kbd.k { display: none; }
  .pop { position: fixed; z-index: 1000; width: 440px; max-width: calc(100vw - 16px); max-height: 70vh; overflow: auto;
    background: var(--card-background-color); color: var(--primary-text-color); border-radius: 12px;
    box-shadow: 0 6px 24px rgba(0,0,0,.25); padding: 6px; display: none; font-size: 14px; }
  .pop.open { display: block; }
  ${RESULT_CSS}
  .r { display: flex; gap: 10px; align-items: flex-start; padding: 6px 8px; }
  .r ha-icon { --mdc-icon-size: 18px; color: var(--secondary-text-color); margin-top: 1px; flex: none; }
  .b { flex: 1; min-width: 0; }
  .t { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .s { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .st { float: none; flex: none; color: var(--secondary-text-color); font-size: .85em; margin-top: 2px; max-width: 110px;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .foot { display: block; padding: 8px 10px 4px; font-size: .85em; color: var(--primary-color); cursor: pointer;
    border-top: 1px solid var(--divider-color); margin-top: 4px; }
  .foot.sel { background: var(--secondary-background-color); border-radius: 8px; }
  .note { padding: 10px; color: var(--secondary-text-color); font-size: .9em; }
  button.icon { display: none; background: none; border: 0; color: inherit; padding: 8px; cursor: pointer; }
  @media (max-width: 700px) { .wrap { display: none; } button.icon { display: block; } }
</style>
<div class="wrap">
  <ha-icon class="lead" icon="mdi:magnify"></ha-icon>
  <input type="search" placeholder="Search" autocomplete="off" spellcheck="false" aria-label="Search Home Assistant">
  <kbd class="k">${esc(SETTINGS.shortcut)}</kbd>
</div>
<button class="icon" title="Search"><ha-icon icon="mdi:magnify"></ha-icon></button>
<div class="pop"></div>`;
    this._input = root.querySelector('input');
    this._pop = root.querySelector('.pop');
    this._sel = -1;
    root.querySelector('button.icon').addEventListener('click', () => navigate(SEARCH_PATH));
    this._input.addEventListener('focus', () => {
      Index.ensure().then(() => this._search());
      this._search();
    });
    this._input.addEventListener('input', () => {
      clearTimeout(this._t);
      this._t = setTimeout(() => this._search(), 60);
    });
    this._input.addEventListener('keydown', (e) => this._key(e));
    this._pop.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the box
    this._pop.addEventListener('click', (e) => this._click(e));
    this._input.addEventListener('blur', () => setTimeout(() => this._close(), 120));
    window.addEventListener('resize', () => this._place());
  }

  _place() {
    const r = this._input.getBoundingClientRect();
    const w = Math.min(440, window.innerWidth - 16);
    this._pop.style.top = r.bottom + 6 + 'px';
    this._pop.style.left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)) + 'px';
  }

  _close() {
    this._pop.classList.remove('open');
  }

  _search() {
    const q = this._input.value.trim();
    if (!q || this.shadowRoot.activeElement !== this._input) {
      this._close();
      return;
    }
    this._place();
    this._pop.classList.add('open');
    if (!Index.ms) {
      this._pop.innerHTML = '<div class="note">Building the index…</div>';
      return;
    }
    const { hits, terms } = Index.search(q);
    const h = getHass();
    this._flat = hits.slice(0, 10);
    this._sel = -1; // nothing picked: Enter opens the full Search page; ↓ then Enter opens a result
    this._pop.innerHTML = this._flat.map((d, i) => {
      const st = d.type === 'entity' ? `<span class="st">${esc(stateText(h, d.entity))}</span>` : '';
      const sn = d.snippet ? snippet(d.text, terms, 140) : '';
      return `<div class="r" data-i="${i}"><ha-icon icon="${d.icon || TYPES[d.type].icon}"></ha-icon><div class="b">
        <div class="t">${chip(d.type)}${mark(d.title, terms)}</div><div class="m">${mark(d.meta || '', terms)}</div>${sn ? `<div class="s">${sn}</div>` : ''}</div>${st}</div>`;
    }).join('') + (hits.length ? `<div class="foot" data-i="${this._flat.length}">All ${hits.length} results →</div>` : '<div class="note">Nothing found.</div>');
    this._highlight();
  }

  _highlight() {
    this._pop.querySelectorAll('[data-i]').forEach((el) => el.classList.toggle('sel', +el.dataset.i === this._sel));
    this._pop.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
  }

  _key(e) {
    const n = (this._flat?.length || 0) + 1; // + the "All results" row
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!this._pop.classList.contains('open')) return this._search();
      this._sel = this._sel < 0 ? (e.key === 'ArrowDown' ? 0 : n - 1) : (this._sel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      this._highlight();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      this._go(this._sel); // -1 (or the "All results" row): the Search page
    } else if (e.key === 'Escape') {
      if (this._input.value) this._input.value = '';
      this._close();
      this._input.blur();
    }
  }

  _click(e) {
    const el = e.target.closest('[data-i]');
    if (el) this._go(+el.dataset.i);
  }

  _go(i) {
    const q = this._input.value.trim();
    if (!q) return;
    const d = this._flat?.[i];
    this._close();
    this._input.blur();
    if (d) {
      openResult(d, this);
    } else {
      navigate(SEARCH_PATH + '?q=' + encodeURIComponent(q));
    }
  }
}

// Put the box in the current page's top bar, left of its icons. HA pages draw their own bars, but
// they come in a few kinds: dashboards (and Energy) use hui-root's toolbar; Activity, History,
// Calendar, Media, Developer tools and the Settings start page use ha-top-app-bar-fixed (or its
// two-pane variant) with a slot="actionItems"; other Settings pages use hass-subpage /
// hass-tabs-subpage(-data-table) with a slot="toolbar-icon". Pages re-render their bars, so check
// on every navigation and once a second (cheap while the box is still on screen).
const BAR_SLOTS = {
  'HA-TOP-APP-BAR-FIXED': 'actionItems',
  'HA-TWO-PANE-TOP-APP-BAR-FIXED': 'actionItems',
  'HASS-SUBPAGE': 'toolbar-icon',
  'HASS-TABS-SUBPAGE': 'toolbar-icon',
  'HASS-TABS-SUBPAGE-DATA-TABLE': 'toolbar-icon',
};
let currentBox = null;

function findDeep(root, test, depth = 0) {
  if (!root || depth > 8) return null;
  for (const el of root.querySelectorAll('*')) {
    if (test(el)) return el;
    if (el.shadowRoot) {
      const f = findDeep(el.shadowRoot, test, depth + 1);
      if (f) return f;
    }
  }
  return null;
}

function currentPanel() {
  const main = document.querySelector('home-assistant')?.shadowRoot?.querySelector('home-assistant-main');
  const resolver = main?.shadowRoot?.querySelector('partial-panel-resolver');
  return [...(resolver?.children || [])].find((p) => p.offsetParent !== null || p.getClientRects().length) || resolver?.lastElementChild || null;
}

// In tabbed pages the toolbar-icon slot sits in a block <div> that shrinks when the tabs are
// wide (Settings > Integrations: 4 tabs), so the box and the page's own menu button wrapped onto
// two lines and the box was pushed above the top edge. Lay it out as one row that doesn't shrink;
// the tab bar (flex: 1) gives way instead.
function keepOnOneLine(bar) {
  const tabs = bar.tagName === 'HASS-TABS-SUBPAGE' ? bar : bar.shadowRoot?.querySelector('hass-tabs-subpage');
  const holder = tabs?.shadowRoot?.querySelector('#toolbar-icon');
  if (holder) Object.assign(holder.style, { display: 'flex', alignItems: 'center', flexShrink: '0' });
}

function injectBox() {
  if (!SETTINGS.top_bar) return;
  if (currentBox?.isConnected && currentBox.getBoundingClientRect().width > 0) return;
  const panel = currentPanel();
  const bar = findDeep(panel?.shadowRoot || panel, (el) => el.tagName === 'HUI-ROOT' || el.tagName in BAR_SLOTS);
  if (!bar) return;
  let box;
  if (bar.tagName === 'HUI-ROOT') {
    const actions = bar.shadowRoot?.querySelector('.toolbar .action-items');
    if (!actions) return;
    box = actions.parentNode.querySelector(':scope > search-everything-box');
    if (!box) {
      box = document.createElement('search-everything-box');
      actions.parentNode.insertBefore(box, actions);
    }
  } else {
    const slot = BAR_SLOTS[bar.tagName];
    box = bar.querySelector(':scope > search-everything-box');
    if (!box) {
      box = document.createElement('search-everything-box');
      box.setAttribute('slot', slot);
      bar.insertBefore(box, bar.querySelector(`:scope > [slot="${slot}"]`));
    }
    keepOnOneLine(bar);
  }
  currentBox = box;
}

// settings from the integration's options (Settings > Devices & services > Search Everything > Configure)
const SETTINGS = { top_bar: true, shortcut: '/' };
async function loadSettings() {
  for (let i = 0; i < 60 && !getHass()?.connection; i++) await new Promise((r) => setTimeout(r, 500));
  const s = await getHass()?.callWS({ type: 'search_everything/config' }).catch(() => null);
  if (s) Object.assign(SETTINGS, s);
  if (!SETTINGS.top_bar) document.querySelectorAll('search-everything-box').forEach((b) => b.remove());
  if (!SETTINGS.top_bar && currentBox) currentBox.remove();
  injectBox();
}

if (!customElements.get('search-everything-panel')) {
  customElements.define('search-everything-panel', SearchEverythingPanel);
  customElements.define('search-everything-box', SearchEverythingBox);

  loadSettings();
  window.addEventListener('location-changed', () => [300, 1000, 2500].forEach((ms) => setTimeout(injectBox, ms)));
  setInterval(injectBox, 1000);

  // the shortcut focuses the top-bar box; where there is none, it opens /search
  window.addEventListener('keydown', (e) => {
    if (!SETTINGS.shortcut || e.key !== SETTINGS.shortcut || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.composedPath()[0];
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest?.('.cm-editor, ha-code-editor'))) return;
    e.preventDefault();
    injectBox();
    const box = currentBox?.isConnected ? currentBox : null;
    if (box && box._input && box._input.getBoundingClientRect().width > 0) {
      box._input.focus();
      box._input.select();
      return;
    }
    if (location.pathname.startsWith(SEARCH_PATH)) {
      const page = findDeep(document, (el) => el.tagName === 'SEARCH-EVERYTHING-PANEL');
      page?._input?.focus();
      page?._input?.select();
      return;
    }
    navigate(SEARCH_PATH);
  }, true);
}
