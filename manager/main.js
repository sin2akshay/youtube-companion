import { FILTERS, SORTS, view, filterCounts, fillBudget, totalSecs, fmtTotal } from './model.js';
import * as api from './api.js';
import * as ui from './ui.js';

const $ = ui.$;
const PAGE = 60;
const state = {
  items: [], total: 0, loading: true, firstSeen: {}, query: '', filterId: 'all', sortId: 'newest',
  selected: new Set(), plan: null, minutes: 30, shown: PAGE, busy: false,
};
let visible = [];

const byId = () => new Map(state.items.map((i) => [i.id, i]));
const setStatus = (t) => { $('#status').textContent = t; };

/* ---------- snackbar and confirm ---------- */
let snackTimer;
function snack(text, actionLabel, onAction) {
  const el = $('#snack');
  clearTimeout(snackTimer);
  el.replaceChildren(ui.h('span', {}, text), actionLabel && ui.h('button', { onclick: () => { el.hidden = true; onAction(); } }, actionLabel));
  el.hidden = false;
  snackTimer = setTimeout(() => { el.hidden = true; }, 12000);
}
function confirmDialog(title, body, okLabel) {
  const d = $('#confirm');
  $('#c-title').textContent = title; $('#c-body').textContent = body; $('#c-ok').textContent = okLabel;
  return new Promise((res) => { d.addEventListener('close', () => res(d.returnValue === 'ok'), { once: true }); d.showModal(); });
}

/* ---------- rendering ---------- */
function computeVisible() {
  if (state.filterId === 'plan' && state.plan) {
    const m = byId();
    visible = state.plan.items.map((p) => m.get(p.id)).filter(Boolean);
  } else {
    visible = view(state.items, state);
  }
}

function renderList() {
  const list = $('#list');
  const total = Math.max(state.total, state.items.length);
  const planMode = state.filterId === 'plan';
  const slice = visible.slice(0, state.shown);
  if (!slice.length) {
    list.replaceChildren(ui.h('div', { class: 'empty' }, state.items.length ? 'No videos match. Try another search or filter.' : 'Nothing loaded yet.'));
    return;
  }
  list.replaceChildren(...slice.map((item, n) => ui.row(item, {
    total, number: planMode ? n + 1 : 0, selected: state.selected.has(item.id), onToggle: toggle, onRemove: removeOne,
  })));
}

function renderSide() {
  const extra = state.plan ? [{ id: 'plan', label: 'Watch plan' }] : [];
  const counts = { ...filterCounts(state.items, state.firstSeen), plan: state.plan?.items.length || 0 };
  ui.chips($('#chips'), FILTERS, counts, state.filterId, (id) => { state.filterId = id; state.shown = PAGE; render(); }, extra);
  ui.stats($('#stats'), state.items, visible.length, state.loading, state.total);
  ui.budget($('#budget'), {
    minutes: state.minutes, plan: state.plan,
    onPick: pickBudget, onClear: () => { state.plan = null; if (state.filterId === 'plan') state.filterId = 'all'; render(); },
    onOpen: () => window.open(`https://www.youtube.com/watch?v=${state.plan.items[0].id}&list=WL`, '_blank', 'noopener'),
  });
  renderSelbar();
}

function renderSelbar() {
  const m = byId();
  const secs = [...state.selected].reduce((s, id) => s + (m.get(id)?.secs || 0), 0);
  ui.selbar($('#selbar'), {
    count: state.selected.size, secs, shownCount: visible.length,
    onAll: () => { visible.forEach((i) => state.selected.add(i.id)); render(); },
    onClear: () => { state.selected.clear(); render(); },
    onRemove: removeSelected,
  });
}

function render() { computeVisible(); renderList(); renderSide(); }

/* ---------- actions ---------- */
function toggle(id, on) {
  on ? state.selected.add(id) : state.selected.delete(id);
  $(`.row[data-id="${id}"]`)?.classList.toggle('sel', on);
  renderSelbar();
}

function pickBudget(minutes) {
  state.minutes = minutes;
  computeVisible();
  const base = state.filterId === 'plan' ? view(state.items, { ...state, filterId: 'all' }) : visible;
  const picked = fillBudget(base, minutes);
  if (!picked.length) { snack(`No video fits in ${minutes} minutes with the current filter.`); return; }
  state.plan = { items: picked.map((p) => ({ id: p.id })), secs: totalSecs(picked) };
  state.filterId = 'plan'; state.shown = PAGE;
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function removeIds(ids, label) {
  if (state.busy || !ids.length) return;
  state.busy = true;
  try {
    const m = byId();
    const removed = ids.map((id) => m.get(id)).filter(Boolean);
    setStatus(`Removing ${ids.length}…`);
    await api.removeIds(ids);
    const gone = new Set(ids);
    state.items = state.items.filter((i) => !gone.has(i.id));
    state.items.sort((a, b) => a.pos - b.pos).forEach((i, n) => { i.pos = n + 1; });
    ids.forEach((id) => state.selected.delete(id));
    if (state.plan) state.plan.items = state.plan.items.filter((p) => !gone.has(p.id));
    await api.persist(state.items);
    setStatus(`${state.items.length.toLocaleString()} videos`);
    render();
    snack(label || `Removed ${removed.length} video${removed.length === 1 ? '' : 's'}`, 'Undo', () => undo(removed.map((r) => r.id)));
  } catch (e) {
    setStatus('');
    snack('Could not remove: ' + e.message);
  } finally { state.busy = false; }
}

async function undo(ids) {
  try {
    await api.addIds(ids);
    snack('Added back. YouTube puts them at the end of your list, as the most recently saved.');
    await load(true);
  } catch (e) { snack('Could not undo: ' + e.message); }
}

const removeOne = (item) => removeIds([item.id], `Removed “${item.title.slice(0, 50)}”`);

async function removeSelected() {
  const m = byId();
  const ids = [...state.selected].filter((id) => m.has(id));
  const secs = ids.reduce((s, id) => s + m.get(id).secs, 0);
  const ok = await confirmDialog(`Remove ${ids.length.toLocaleString()} video${ids.length === 1 ? '' : 's'} from Watch Later?`,
    `${fmtTotal(secs)} of video. You can undo right after, but undone videos return as the most recently saved.`, 'Remove');
  if (ok) removeIds(ids);
}

/* ---------- loading ---------- */
let renderTimer = 0;
const renderSoon = () => { if (!renderTimer) renderTimer = setTimeout(() => { renderTimer = 0; render(); }, 120); };
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/* Show what is already stored straight away, then refresh from YouTube page by page. */
async function load(force) {
  const cache = await api.loadCache();
  const hadCache = cache.items.length > 0;
  if (hadCache) {
    Object.assign(state, { items: cache.items, firstSeen: cache.firstSeen, total: cache.items.length, loading: false });
    setStatus(`${cache.items.length.toLocaleString()} videos · saved ${clock(cache.time)} · updating…`);
  } else { state.loading = true; setStatus('Connecting to YouTube…'); }
  render();
  $('#refresh').disabled = true;
  try {
    const fresh = await api.refresh((p) => {
      state.total = p.total;
      if (!hadCache) { state.items = p.items; state.loading = false; renderSoon(); }
      setStatus(`${hadCache ? 'Updating' : 'Loading'} ${p.loaded.toLocaleString()} of ${p.total.toLocaleString()}…`);
    }, setStatus);
    state.items = fresh.items; state.firstSeen = fresh.firstSeen; state.total = fresh.items.length;
    const have = new Set(fresh.items.map((i) => i.id));
    state.selected = new Set([...state.selected].filter((id) => have.has(id)));
    setStatus(`${fresh.items.length.toLocaleString()} videos · updated ${clock(fresh.time)}`);
  } catch (e) {
    setStatus(state.items.length ? `Showing saved copy. ${e.message}` : e.message);
  } finally { state.loading = false; $('#refresh').disabled = false; render(); }
}

/* ---------- wiring ---------- */
$('#sort').replaceChildren(...SORTS.map((s) => ui.h('option', { value: s.id }, s.label)));
$('#sort').addEventListener('change', (e) => { state.sortId = e.target.value; state.shown = PAGE; render(); });
let qTimer;
$('#q').addEventListener('input', (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => { state.query = e.target.value; state.shown = PAGE; render(); }, 150); });
$('#refresh').addEventListener('click', () => load(true));
new IntersectionObserver((entries) => {
  if (entries[0].isIntersecting && state.shown < visible.length) { state.shown += PAGE; renderList(); }
}, { rootMargin: '600px' }).observe($('#sentinel'));

load(false);
