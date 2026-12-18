'use strict';
const DEFAULTS = {
  wlInfoIcon: true, wlMenuRemove: true,
  toolbar: true, toolbarStyle: 'bar',
  miniPlayer: true, miniCorner: 'br', miniSize: 'm', miniTrigger: 'scroll', miniAutoClose: true,
  transcript: true, transcriptFormat: 'txt-time', aiTools: true,
  defaultSpeed: 1, stopAutoplay: true,
  hideShorts: false, hideWatched: false, watchedThreshold: 80,
  hideMixes: false, hideComments: false, hidePromos: false,
};
const num = (v) => [String(v), v];
const TABS = [
  { id: 'wl', label: 'Watch Later', rows: [
    { k: 'wlInfoIcon', t: 'Show saved icon', s: 'Marks videos already in Watch Later' },
    { k: 'wlMenuRemove', t: 'Show “Remove from Watch Later” in video menus', s: 'In the three-dot menu, with Undo' },
  ] },
  { id: 'player', label: 'Player', rows: [
    { k: 'toolbar', t: 'Control toolbar', s: 'Speed, loop, A–B, screenshot, boost', opts: [
      { k: 'toolbarStyle', l: 'Style', c: [['bar', 'In player bar'], ['rail', 'Hover rail'], ['menu', 'Tools menu'], ['strip', 'Floating strip']] }] },
    { k: 'miniPlayer', t: 'Mini player', s: 'Docks the video when you scroll', opts: [
      { k: 'miniCorner', l: 'Corner', c: [['br', 'Bottom right'], ['bl', 'Bottom left'], ['tr', 'Top right'], ['tl', 'Top left']] },
      { k: 'miniSize', l: 'Size', c: [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']] },
      { k: 'miniTrigger', l: 'Open', c: [['scroll', 'When player scrolls away'], ['comments', 'At comments only']] },
      { k: 'miniAutoClose', l: 'Close when back at video', bool: true }] },
    { k: 'transcript', t: 'Transcript download', s: 'Toolbar shortcut and a Download button in the panel', opts: [
      { k: 'transcriptFormat', l: 'Default format', c: [['txt-time', 'Transcript with timestamps (.txt)'], ['txt', 'Transcript only (.txt)'], ['srt', 'Subtitles (.srt)']] }] },
    { k: 'stopAutoplay', t: 'Stop autoplay of next video' },
    { sel: 'defaultSpeed', t: 'Default speed', c: [0.75, 1, 1.25, 1.5, 1.75, 2].map((n) => [n, n + '×']) },
  ] },
  { id: 'ai', label: 'AI', rows: [] },
  { id: 'feed', label: 'Feed', rows: [
    { k: 'hideShorts', t: 'Hide Shorts' },
    { k: 'hideWatched', t: 'Hide watched videos', opts: [
      { k: 'watchedThreshold', l: 'Hide when watched', c: [50, 70, 80, 90, 100].map((n) => [n, n + '% or more']) }] },
    { k: 'hideMixes', t: 'Hide Mixes' },
    { k: 'hideComments', t: 'Hide comments' },
    { k: 'hidePromos', t: 'Hide promoted slots', s: 'Feed promos, not video ads' },
  ] },
];

let S = { ...DEFAULTS }, tab = 0, LLM = { apiKey: '', model: 'gemini-3.1-flash-lite' };
const saveLlm = (k, v) => { LLM[k] = v.trim(); chrome.storage.local.set({ llm: LLM }); };
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k.startsWith('on') ? e.addEventListener(k.slice(2), v) : e.setAttribute(k, v);
  e.append(...kids.flat().filter((x) => x != null && x !== false));
  return e;
};
const save = (k, v) => { S[k] = v; chrome.storage.local.set({ settings: S }); render(); };
const coerce = (cur, val) => (typeof cur === 'number' ? Number(val) : val);

function toggle(k) {
  const c = el('input', { type: 'checkbox', class: 'sw', 'aria-label': k });
  c.checked = !!S[k];
  c.addEventListener('change', () => save(k, c.checked));
  return c;
}
function select(k, choices) {
  const s = el('select', {}, choices.map(([v, l]) => { const o = el('option', { value: v }, l); if (String(S[k]) === String(v)) o.selected = true; return o; }));
  s.addEventListener('change', () => save(k, coerce(DEFAULTS[k], s.value)));
  return s;
}


/* ---- AI tab: key check + model list ---- */
const PRESET_MODELS = ['gemini-3.1-flash-lite', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash-lite'];
/* Google's docs (aistudio.google.com/docs/api-key) describe standard keys and newer "authorization" keys (the default for keys
 * created since 2026-05-28) but publish no format for either, so we only reject obvious junk and let Google's reply decide. */
const KEY_RE = /^[0-9A-Za-z._-]{20,}$/;
let liveModels = null;                      /* names fetched from the API for the current key */

async function checkKey(key, hint, sel) {
  const say = (cls, text) => { hint.className = 'keyhint ' + cls; hint.textContent = text; };
  if (!key) return say('', 'Stored only in this browser');
  if (!KEY_RE.test(key)) return say('bad', '✗ This does not look like an API key (too short, or it has spaces or odd characters). Copy it again from aistudio.google.com/apikey');
  say('wait', 'Checking key…');
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } });
    if (!res.ok) { const j = await res.json().catch(() => ({})); return say('bad', `✗ Google rejected this key (${res.status}${j.error?.message ? ': ' + j.error.message : ''}). ` + (res.status === 401 ? 'A brand-new key can take up to a minute to activate: wait and retry. Otherwise create a new one at aistudio.google.com/apikey' : 'Create a new key at aistudio.google.com/apikey')); }
    const j = await res.json();
    liveModels = (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => m.name.replace(/^models\//, '')).filter((n) => /^gemini-/.test(n) && !/(tts|image|live|audio|transcribe|embedding|robotics|omni|computer-use)/.test(n));
    say('ok', `✓ Key works · ${liveModels.length} text models available`);
    fillModels(sel);
  } catch { say('bad', '✗ Could not reach Google to check the key. The format looks right, so it may still work.'); }
}
function fillModels(sel) {
  const names = [...new Set([...(liveModels || []), ...PRESET_MODELS, LLM.model].filter(Boolean))];
  sel.replaceChildren(...names.map((n) => { const o = el('option', { value: n }, n + (PRESET_MODELS.includes(n) ? '' : '')); if (n === LLM.model) o.selected = true; return o; }));
}

function howTo() {
  const ready = !!LLM.apiKey;
  return el('div', { class: 'howto' },
    el('div', { class: 'howto-h' }, el('span', { class: 'howto-i' }, 'i'), 'How to use'),
    el('ol', {},
      el('li', {}, 'Open a YouTube video that has captions.'),
      el('li', {}, 'Click ', el('b', {}, '✦ AI'), ' in the player controls, or press ', el('b', {}, 'Alt+I'), '.'),
      el('li', {}, 'In the sidebar card, pick Summary, Chapters, Flashcards or Clickbait. Each runs once per click and is saved.')),
    el('div', { class: 'howto-s ' + (ready ? 'ok' : 'no') }, ready ? '● Ready: your key is saved' : '● Not ready: paste your key above first'));
}

function renderAi() {
  const key = el('input', { type: 'password', class: 'txt', placeholder: 'Paste Gemini API key', autocomplete: 'off', value: LLM.apiKey || '' });
  const hint = el('div', { class: 'keyhint' });
  const sel = el('select', { class: 'txt' });
  fillModels(sel);
  key.addEventListener('input', () => { const v = key.value.trim(); if (!v || KEY_RE.test(v)) { saveLlm('apiKey', v); checkKey(v, hint, sel); } });
  key.addEventListener('change', () => { saveLlm('apiKey', key.value); checkKey(LLM.apiKey, hint, sel); });
  sel.addEventListener('change', () => saveLlm('model', sel.value));
  if (LLM.apiKey) checkKey(LLM.apiKey, hint, sel); else checkKey('', hint, sel);
  return [
    el('div', { class: 'row col' }, el('div', {}, 'Gemini API key', el('small', {}, 'Free key at aistudio.google.com/apikey')), key, hint),
    el('div', { class: 'row col' }, el('div', {}, 'Model', el('small', {}, 'Free: Flash-Lite 500/day · 3.8 Flash only 20/day')), sel),
    el('div', { class: 'row' }, el('div', {}, 'Show ✦ AI button', el('small', {}, 'In the player controls')), toggle('aiTools')),
    howTo()];
}

function render() {
  const tabs = document.getElementById('tabs');
  tabs.replaceChildren(...TABS.map((t, i) => el('button', { class: i === tab ? 'a' : '', onclick: () => { tab = i; chrome.storage.local.set({ popupTab: i }); render(); } }, t.label)));
  const rows = document.getElementById('rows');
  const manage = TABS[tab].id === 'wl' ? [el('div', { class: 'row' }, el('div', {}, 'Watch Later manager', el('small', {}, 'Search, sort, clean up and plan your list')),
    el('button', { class: 'open-btn', onclick: () => chrome.tabs.create({ url: chrome.runtime.getURL('manager.html') }) }, 'Open'))] : [];
  if (TABS[tab].id === 'ai') { rows.replaceChildren(...renderAi()); renderFoot(); return; }
  rows.replaceChildren(...manage, ...TABS[tab].rows.flatMap((r) => {
    if (r.sel) return [el('div', { class: 'row' }, el('div', {}, r.t), select(r.sel, r.c))];
    const out = [el('div', { class: 'row' }, el('div', {}, r.t, r.s && el('small', {}, r.s)), toggle(r.k))];
    if (S[r.k] && r.opts) {
      out.push(el('div', { class: 'sub' }, r.opts.map((o) =>
        el('label', {}, o.l, o.bool ? toggle(o.k) : select(o.k, o.c)))));
    }
    return out;
  }));
  renderFoot();
}

async function renderFoot() {
  const foot = document.getElementById('foot');
  foot.replaceChildren();
  if (TABS[tab].id !== 'wl') { foot.style.display = 'none'; return; }
  foot.style.display = '';
  const { wlCache, wlError, wlStats } = await chrome.storage.local.get(['wlCache', 'wlError', 'wlStats']);
  const when = wlCache ? new Date(wlCache.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  foot.append(
    el('span', {}, wlError ? `Could not load: ${wlError}` : wlCache ? `${wlCache.ids.length} saved · updated ${when}` + (wlStats ? ` · ${wlStats.matched} of ${wlStats.seen} videos on page` : '') : 'List not loaded yet. Reload YouTube.'),
    el('button', { onclick: () => chrome.storage.local.set({ wlRefresh: Date.now() }) }, 'Refresh'));
}
chrome.storage.onChanged.addListener((c) => { if (c.wlCache || c.wlError || c.wlStats) renderFoot(); });

chrome.storage.local.get(['settings', 'popupTab', 'llm']).then(({ settings, popupTab, llm }) => {
  S = { ...DEFAULTS, ...settings };
  LLM = { ...LLM, ...llm };
  if (Number.isInteger(popupTab) && TABS[popupTab]) tab = popupTab;   /* reopen on the tab used last */
  render();
});
