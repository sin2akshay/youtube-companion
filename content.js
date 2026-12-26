/* YouTube Companion – content script (isolated world).
 * Handles settings, the player toolbar, mini player, transcript download,
 * feed tidying and Watch Later markers. API calls go through bridge.js. */
(() => {
  'use strict';

  /* ---------- settings ---------- */
  const DEFAULTS = {
    wlInfoIcon: true, wlMenuRemove: true,
    toolbar: true, toolbarStyle: 'bar',
    miniPlayer: true, miniCorner: 'br', miniSize: 'm', miniTrigger: 'scroll', miniAutoClose: true,
    transcript: true, transcriptFormat: 'txt-time', aiTools: true,
    defaultSpeed: 1, stopAutoplay: true,
    hideShorts: false, hideWatched: false, watchedThreshold: 80,
    hideMixes: false, hideComments: false, hidePromos: false,
  };
  let S = { ...DEFAULTS };
  let wl = new Set();
  let currentId = '';

  /* ---------- tiny DOM helpers (no innerHTML: YouTube enforces Trusted Types) ---------- */
  const SVG = 'http://www.w3.org/2000/svg';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  function h(tag, attrs = {}, ...kids) {
    const e = tag === 'svg' || tag === 'path' ? document.createElementNS(SVG, tag) : document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') e.setAttribute('class', v);
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) e.setAttribute(k, v);
    }
    for (const c of kids.flat()) if (c !== false && c != null) e.append(c.nodeType ? c : document.createTextNode(c));
    return e;
  }
  const PATHS = {
    spd: 'M20.4 8.6l-1.2 1.9a8 8 0 01-.2 7.5H5.1A8 8 0 0115.6 6.9l1.9-1.2A10 10 0 003.4 19a2 2 0 001.7 1h13.8a2 2 0 001.7-1 10 10 0 00-.2-10.4zM10.6 15.4a2 2 0 002.8 0l5.7-8.5-8.5 5.7a2 2 0 000 2.8z',
    loop: 'M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z',
    ab: 'M4 6h2v12H4zm14 0h2v12h-2zM8 11h8v2H8z',
    cam: 'M9 3L7.2 5H4a2 2 0 00-2 2v12a2 2 0 002 2h16a2 2 0 002-2V7a2 2 0 00-2-2h-3.2L15 3H9zm3 15a5 5 0 110-10 5 5 0 010 10z',
    vol: 'M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0014 8v8a4.5 4.5 0 002.5-4zM14 3.2v2.1a7 7 0 010 13.4v2.1a9 9 0 000-17.6z',
    dl: 'M17 18v1H6v-1H4v3h15v-3h-2zm-1-5l-1.4-1.4-2.6 2.6V4h-2v10.2L7.4 11.6 6 13l5.5 5.5L16 13z',
    pip: 'M19 11h-8v6h8v-6zm4 8V5c0-1.1-.9-2-2-2H3c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2zm-2 0H3V5h18v14z',
    tr: 'M20 4H4a2 2 0 00-2 2v12a2 2 0 002 2h16a2 2 0 002-2V6a2 2 0 00-2-2zM6 10h2v2H6v-2zm0 4h8v2H6v-2zm12 2h-2v-2h2v2zm-4-4h-6v-2h6v2zm4 0h-2v-2h2v2z',
    tools: 'M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z',
    clock: 'M12 2a10 10 0 100 20 10 10 0 000-20zm4.2 14.2L11 13V7h1.5v5.2l4.5 2.7-.8 1.3z',
    clockx: 'M12 2a10 10 0 100 20 10 10 0 000-20zm5 13.6L15.6 17 12 13.4 8.4 17 7 15.6 10.6 12 7 8.4 8.4 7 12 10.6 15.6 7 17 8.4 13.4 12 17 15.6z',
    x: 'M19 6.4L17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z',
    ai: 'M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z',
    exp: 'M19 19H5V5h7V3H5a2 2 0 00-2 2v14a2 2 0 002 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.6l-9.8 9.8 1.4 1.4L19 6.4V10h2V3h-7z',
  };
  const icon = (n) => h('svg', { viewBox: '0 0 24 24', class: 'ytc-i' }, h('path', { d: PATHS[n] }));

  /* ---------- bridge to the page world ---------- */
  const pending = new Map();
  let seq = 0;
  window.addEventListener('message', (e) => {
    if (e.source !== window) return;
    if (e.data?.src === 'ytc-bridge-progress') { progress.get(e.data.reqId)?.(e.data); return; }
    if (e.data?.src !== 'ytc-bridge') return;
    const p = pending.get(e.data.reqId);
    if (p) { pending.delete(e.data.reqId); p(e.data); }
  });
  const progress = new Map();
  const bridge = (type, extra = {}, onProgress) => new Promise((res) => {
    const reqId = ++seq;
    pending.set(reqId, (r) => { progress.delete(reqId); res(r); });
    if (onProgress) progress.set(reqId, onProgress);
    window.postMessage({ src: 'ytc-content', type, reqId, stream: !!onProgress, ...extra }, '*');
    setTimeout(() => { if (pending.delete(reqId)) { progress.delete(reqId); res({ ok: false, error: 'Timed out' }); } }, type === 'fetchWL' ? 180000 : 45000);
  });

  /* ---------- toast ---------- */
  let toastEl, toastTimer;
  function toast(msg, actionLabel, onAction) {
    toastEl?.remove();
    clearTimeout(toastTimer);
    toastEl = h('div', { class: 'ytc-toast' }, h('span', {}, msg),
      actionLabel && h('button', { onclick: () => { toastEl.remove(); onAction?.(); } }, actionLabel));
    document.body.append(toastEl);
    toastTimer = setTimeout(() => toastEl?.remove(), 6000);
  }

  /* ---------- helpers ---------- */
  const video = () => $('#movie_player video.html5-main-video') || $('video');
  const onWatch = () => location.pathname === '/watch';
  const watchId = () => new URLSearchParams(location.search).get('v') || '';
  const fmtTime = (s) => {
    s = Math.max(0, Math.floor(s));
    const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
    return (hh ? hh + ':' + String(mm).padStart(2, '0') : mm) + ':' + String(ss).padStart(2, '0');
  };
  function download(name, blob) {
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  const safeName = (s) => (s || 'video').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80);
  const pageTitle = () => $('h1.ytd-watch-metadata')?.textContent?.trim() || document.title.replace(/ - YouTube$/, '');

  /* ---------- Watch Later list ---------- */
  /* Keep the full list (titles, lengths, positions) in storage so the manager opens instantly. */
  async function storeItems(items) {
    const { wlFirstSeen } = await chrome.storage.local.get('wlFirstSeen');
    const seen = { ...wlFirstSeen }, now = Date.now();
    for (const i of items) if (!seen[i.id]) seen[i.id] = now;
    await chrome.storage.local.set({ wlItems: { items, time: now }, wlFirstSeen: seen });
  }

  async function loadWatchLater(force, quiet) {
    const { wlCache } = await chrome.storage.local.get('wlCache');
    if (wlCache) wl = new Set(wlCache.ids);
    if (!force && wlCache && Date.now() - wlCache.time < 5 * 60 * 1000) return;
    const r = await bridge('fetchWL');
    if (r.ok && !r.ids.length) {
      const msg = 'Watch Later came back empty (empty list or unrecognised response)';
      console.warn('[YouTube Companion]', msg);
      chrome.storage.local.set({ wlError: msg });
      if (force) toast(msg);
    } else if (r.ok) {
      wl = new Set(r.ids);
      chrome.storage.local.set({ wlCache: { ids: r.ids, time: Date.now() }, wlError: '' });
      storeItems(r.items);
      scheduleScan();
      if (force && !quiet) toast(`Watch Later list updated: ${r.ids.length} videos`);
    } else {
      console.warn('[YouTube Companion] Watch Later load failed:', r.error);
      chrome.storage.local.set({ wlError: r.error });
      if (force) toast('Could not read Watch Later: ' + r.error);
    }
  }
  const saveWlCache = () => chrome.storage.local.set({ wlCache: { ids: [...wl], time: Date.now() } });

  async function removeFromWatchLater(id) {
    const r = await bridge('edit', { action: 'remove', id });
    if (!r.ok) return toast('Could not remove: ' + r.error);
    wl.delete(id); saveWlCache(); scheduleScan();
    const undo = async () => {
      const a = await bridge('edit', { action: 'add', id });
      if (a.ok) { wl.add(id); saveWlCache(); scheduleScan(); toast('Added back to Watch Later'); }
      else toast('Could not undo: ' + a.error);
    };
    toast('Removed from Watch Later', 'Undo', undo);
  }

  /* ---------- feed items ---------- */
  const ITEM = 'ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, yt-lockup-view-model';
  const idOf = (el) => {
    const a = el.querySelector('a[href*="/watch?v="]');
    if (!a) return '';
    try { return new URL(a.href, location.origin).searchParams.get('v') || ''; } catch { return ''; }
  };

  function processItem(el) {
    const id = idOf(el);
    const thumb = $('ytd-thumbnail, yt-thumbnail-view-model, a#thumbnail', el)
      || $('a[href*="/watch?v="] img, a[href*="/watch?v="] yt-image', el)?.closest('a')?.parentElement;
    if (id && wl.has(id)) stats.matched++;
    stats.seen++;
    if (thumb) {
      const badge = $(':scope > .ytc-wl', thumb);
      const want = S.wlInfoIcon && id && wl.has(id);
      if (want && !badge) {
        thumb.append(h('span', { class: 'ytc-wl', title: 'Saved to Watch Later' }, icon('clock'), h('span', {}, 'Saved')));
      } else if (!want && badge) badge.remove();
    }
    let hide = false;
    if (S.hideWatched && !/^\/(feed\/history|playlist)/.test(location.pathname)) {
      const bar = $('#progress, [class*="WatchedProgressBarSegment"]', el);
      const pct = parseFloat(bar?.style.width || '');
      if (pct >= S.watchedThreshold) hide = true;
    }
    el.classList.toggle('ytc-hidden', hide);
  }

  /* ---------- three-dot menu: Remove from Watch Later ---------- */
  let menuId = '';
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    const item = t.closest(ITEM);
    if (item && !t.closest('a[href*="/watch"]')) menuId = idOf(item);
    else if (t.closest('ytd-watch-metadata ytd-menu-renderer')) menuId = watchId();
  }, true);

  /* For a saved video YouTube's own "Save to Watch Later" row is rewritten in place
   * to "Remove from Watch Later". Reusing the native row keeps YouTube's styling and
   * the menu height, so there is no extra row, no scrollbar and no duplicate option. */
  const SAVE_TEXT = 'Save to Watch Later', REMOVE_TEXT = 'Remove from Watch Later';
  const REMOVE_ICON = 'M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10 10-4.5 10-10S17.5 2 12 2zm0 18c-4.4 0-8-3.6-8-8s3.6-8 8-8 8 3.6 8 8-3.6 8-8 8zm3.6-13L12 10.6 8.4 7 7 8.4l3.6 3.6L7 15.6 8.4 17l3.6-3.6 3.6 3.6 1.4-1.4-3.6-3.6L17 8.4 15.6 7z';
  const ROWS = 'yt-list-item-view-model, ytd-menu-service-item-renderer';
  const leafWithText = (row, text) => $$('*', row).find((n) => !n.children.length && n.textContent.trim() === text);

  function swapRow(row, on) {
    if (on && !row.dataset.ytcSwap) {
      const label = leafWithText(row, SAVE_TEXT);
      const path = $('svg path', row);
      if (!label) return;
      row.dataset.ytcSwap = '1';
      /* The label's own text is left alone (YouTube re-renders it and would double it up);
       * CSS hides it and draws the new text in its place. */
      label.style.setProperty('--ytc-fs', getComputedStyle(label).fontSize);
      label.dataset.ytcLab = '1';
      if (path) { row.dataset.ytcPath = path.getAttribute('d'); path.setAttribute('d', REMOVE_ICON); }
      /* The old-style menu is sized for the shorter text: let it grow to fit. */
      const popup = row.closest('ytd-menu-popup-renderer');
      if (popup) { popup.style.maxWidth = 'none'; popup.style.overflow = 'visible'; const dd = popup.closest('tp-yt-iron-dropdown'); if (dd) { dd.style.maxWidth = 'none'; dd.refit?.(); } }
    } else if (!on && row.dataset.ytcSwap) {
      const label = $('[data-ytc-lab]', row);
      if (label) { delete label.dataset.ytcLab; label.style.removeProperty('--ytc-fs'); }
      const path = $('svg path', row);
      if (path && row.dataset.ytcPath) path.setAttribute('d', row.dataset.ytcPath);
      delete row.dataset.ytcSwap; delete row.dataset.ytcPath;
    }
  }

  function syncMenu() {
    const want = S.wlMenuRemove && menuId && wl.has(menuId);
    for (const row of $$(ROWS)) {
      if (row.dataset.ytcSwap) { swapRow(row, !!want && row.getClientRects().length > 0); continue; }
      if (want && row.getClientRects().length && leafWithText(row, SAVE_TEXT)) swapRow(row, true);
    }
  }

  document.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    const saveRow = t?.closest(ROWS);
    if (saveRow && !saveRow.dataset.ytcSwap && menuId && leafWithText(saveRow, SAVE_TEXT)) {
      /* YouTube is about to save this video: remember it now, then confirm with a real refresh */
      wl.add(menuId); saveWlCache(); setTimeout(scheduleScan, 300);
      setTimeout(() => loadWatchLater(true, true), 3000);
    }
    const row = t?.closest('[data-ytc-swap]');
    if (!row) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const id = menuId;
    document.body.click();
    if (id) removeFromWatchLater(id);
  }, true);

  /* ---------- player toolbar ---------- */
  const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
  const BOOSTS = [1, 1.5, 2, 3];
  const ab = { a: null, b: null };
  let audio = null;
  const fmtRate = (r) => String(+r.toFixed(2)) + '×';

  function cycleSpeed(dir) {
    const v = video(); if (!v) return;
    let i = SPEEDS.findIndex((s) => s >= v.playbackRate - 0.001);
    if (i < 0) i = SPEEDS.length - 1;
    i = Math.min(SPEEDS.length - 1, Math.max(0, i + dir));
    v.playbackRate = SPEEDS[i];
    refreshToolbar();
  }
  function toggleAB() {
    const v = video(); if (!v) return;
    if (ab.a == null) { ab.a = v.currentTime; toast('Repeat start set at ' + fmtTime(ab.a)); }
    else if (ab.b == null) {
      if (v.currentTime <= ab.a + 0.5) return toast('Pick an end point after the start');
      ab.b = v.currentTime; toast(`Repeating ${fmtTime(ab.a)} to ${fmtTime(ab.b)}`);
    } else { ab.a = ab.b = null; toast('A–B repeat cleared'); }
    refreshToolbar();
  }
  function cycleBoost() {
    const v = video(); if (!v) return;
    try {
      if (!audio) {
        const ctx = new AudioContext();
        const gain = ctx.createGain();
        ctx.createMediaElementSource(v).connect(gain);
        gain.connect(ctx.destination);
        audio = { ctx, gain, level: 0 };
      }
      audio.ctx.resume();
      audio.level = (audio.level + 1) % BOOSTS.length;
      audio.gain.gain.value = BOOSTS[audio.level];
      toast('Volume boost ' + Math.round(BOOSTS[audio.level] * 100) + '%');
    } catch { toast('Volume boost is not available on this video'); }
    refreshToolbar();
  }
  function screenshot() {
    const v = video(); if (!v || !v.videoWidth) return;
    const c = h('canvas', { width: v.videoWidth, height: v.videoHeight });
    c.getContext('2d').drawImage(v, 0, 0);
    c.toBlob((b) => {
      if (!b) return toast('Could not capture this frame');
      download(`${safeName(pageTitle())} ${fmtTime(v.currentTime).replace(/:/g, '-')}.png`, b);
    }, 'image/png');
  }
  async function pip() {
    const v = video(); if (!v) return;
    try { document.pictureInPictureElement ? await document.exitPictureInPicture() : await v.requestPictureInPicture(); }
    catch { toast('Picture-in-picture is not available'); }
  }

  const ACTIONS = [
    { id: 'speed', icon: 'spd', title: () => `Playback speed ${fmtRate(video()?.playbackRate || 1)}`, hint: 'Click: faster · Right-click: slower',
      label: () => fmtRate(video()?.playbackRate || 1), run: (e) => cycleSpeed(e?.type === 'contextmenu' ? -1 : 1) },
    { id: 'loop', icon: 'loop', title: () => 'Loop video', key: 'Alt+L', code: 'KeyL', on: () => !!video()?.loop,
      run: () => { const v = video(); if (v) v.loop = !v.loop; refreshToolbar(); } },
    { id: 'ab', icon: 'ab', title: () => 'A–B repeat', hint: 'Set start, set end, then clear', key: 'Alt+A', code: 'KeyA', on: () => ab.a != null, run: toggleAB },
    { id: 'shot', icon: 'cam', title: () => 'Save screenshot', key: 'Alt+S', code: 'KeyS', run: screenshot },
    { id: 'boost', icon: 'vol', title: () => 'Volume boost ' + Math.round((audio ? BOOSTS[audio.level] : 1) * 100) + '%', key: 'Alt+B', code: 'KeyB', on: () => audio && audio.level > 0, run: cycleBoost },
    { id: 'pip', icon: 'pip', title: () => 'Picture-in-picture', run: pip },
    { id: 'tr', icon: 'tr', title: () => hasTranscript() ? 'Show transcript' : 'No transcript for this video', key: 'Alt+T', code: 'KeyT',
      on: () => !!openTranscriptPanel(), off: () => !hasTranscript(), run: () => toggleTranscript(), if: () => S.transcript },
    { id: 'ai', icon: 'ai', title: () => 'AI tools: summary, chapters, flashcards, clickbait', hint: 'Needs a Gemini key (extension popup, AI tab)', key: 'Alt+I', code: 'KeyI',
      on: () => !!ai, off: () => !hasTranscript(), run: () => toggleAi(), if: () => S.aiTools },
  ];

  /* Tooltips styled like YouTube's own player tooltips */
  let tipEl = null;
  function hideTip() { tipEl?.remove(); tipEl = null; }
  function showTip(btn) {
    hideTip();
    const player = $('#movie_player');
    if (!player || mini) return;
    const a = btn.dataset.id === 'tools' ? { title: () => 'Tools' } : ACTIONS.find((x) => x.id === btn.dataset.id);
    if (!a) return;
    tipEl = h('div', { class: 'ytc-tip' },
      h('div', {}, h('span', {}, a.title()), a.key && h('span', { class: 'ytc-key' }, a.key)),
      a.hint && h('div', { class: 'ytc-tip-h' }, a.hint));
    /* Top-level layer: inside the player, its transforms and overflow clip the tip and the masthead covers it. */
    (document.fullscreenElement || document.documentElement).append(tipEl);
    const r = btn.getBoundingClientRect(), t = tipEl.getBoundingClientRect();
    const x = Math.min(innerWidth - t.width / 2 - 8, Math.max(t.width / 2 + 8, r.left + r.width / 2));
    tipEl.style.left = x + 'px';
    /* Above the button, or below it when there is no room above. */
    if (r.top - t.height - 10 < 8) { tipEl.style.transform = 'translateX(-50%)'; tipEl.style.top = Math.min(innerHeight - t.height - 8, r.bottom + 10) + 'px'; }
    else tipEl.style.top = r.top - 10 + 'px';
  }
  document.addEventListener('mouseover', (e) => { const b = e.target.closest?.('.ytc-tb .ytc-btn'); if (b) showTip(b); else if (tipEl) hideTip(); });
  document.addEventListener('click', hideTip, true);

  /* Keyboard shortcuts (Alt + letter) for the toolbar actions */
  document.addEventListener('keydown', (e) => {
    if (!S.toolbar || !onWatch() || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.target.closest?.('input, textarea, [contenteditable="true"]')) return;
    const a = ACTIONS.find((x) => x.code === e.code && (!x.if || x.if()));
    if (a) { e.preventDefault(); a.run(e); }
  }, true);

  function actionButton(a, cls) {
    const label = a.label?.();
    const btn = h('button', { class: `ytc-btn ${cls || ''}`, 'data-id': a.id, 'aria-label': a.title(),
      onclick: (e) => { e.stopPropagation(); a.run(e); },
      oncontextmenu: (e) => { if (a.id === 'speed') { e.preventDefault(); e.stopPropagation(); a.run(e); } },
      ondblclick: (e) => e.stopPropagation() }, icon(a.icon), label && h('span', { class: 'ytc-lab' }, label));
    return btn;
  }

  let toolsOpen = false;
  function buildToolbar(player) {
    const acts = ACTIONS.filter((a) => !a.if || a.if());
    const style = S.toolbarStyle;
    let root;
    if (style === 'menu') {
      const pop = h('div', { class: 'ytc-pop' }, acts.map((a) => h('div', {
        class: 'ytc-pop-row', 'data-id': a.id, onclick: (e) => { e.stopPropagation(); a.run(e); },
        oncontextmenu: (e) => { if (a.id === 'speed') { e.preventDefault(); a.run(e); } },
      }, icon(a.icon), h('span', {}, a.title().split(' (')[0]), h('span', { class: 'ytc-pv' }))));
      const btn = h('button', { class: 'ytc-btn', 'data-id': 'tools', 'aria-label': 'Tools', onclick: (e) => { e.stopPropagation(); toolsOpen = !toolsOpen; root.classList.toggle('open', toolsOpen); } }, icon('tools'));
      root = h('div', { class: 'ytc-tb ytc-menu', 'data-style': style }, btn, pop);
      $('.ytp-right-controls', player)?.prepend(root);
    } else if (style === 'bar') {
      root = h('div', { class: 'ytc-tb ytc-bar', 'data-style': style }, acts.map((a) => actionButton(a)));
      $('.ytp-right-controls', player)?.prepend(root);
    } else {
      root = h('div', { class: `ytc-tb ${style === 'rail' ? 'ytc-rail' : 'ytc-strip'}`, 'data-style': style },
        acts.map((a) => actionButton(a)));
      player.append(root);
    }
    return root;
  }

  function refreshToolbar() {
    const root = $('.ytc-tb');
    if (!root) return;
    for (const a of ACTIONS) {
      for (const el of $$(`[data-id="${a.id}"]`, root)) {
        el.classList.toggle('on', !!a.on?.());
        el.classList.toggle('ytc-off', !!a.off?.());
        if (el.classList.contains('ytc-btn')) el.setAttribute('aria-label', a.title());
        const lab = $('.ytc-lab', el); if (lab && a.label) lab.textContent = a.label();
        const pv = $('.ytc-pv', el);
        if (pv) pv.textContent = a.id === 'speed' ? fmtRate(video()?.playbackRate || 1) : a.id === 'boost' ? Math.round((audio ? BOOSTS[audio.level] : 1) * 100) + '%' : a.on?.() ? 'On' : '';
      }
    }
  }

  function syncToolbar() {
    const player = $('#movie_player');
    const existing = $('.ytc-tb');
    const want = S.toolbar && onWatch() && player;
    const sig = S.toolbarStyle + (S.transcript ? 't' : '') + (S.aiTools ? 'a' : '');
    if (!want) { existing?.remove(); return; }
    if (existing && (existing.dataset.sig !== sig || !player.contains(existing))) existing.remove();
    if (!$('.ytc-tb')) {
      const root = buildToolbar(player);
      if (root) root.dataset.sig = sig;
    }
    refreshToolbar();
  }

  /* A–B repeat and default speed */
  document.addEventListener('timeupdate', (e) => {
    const v = e.target;
    if (ab.a != null && ab.b != null && v === video() && (v.currentTime >= ab.b || v.currentTime < ab.a - 0.5)) v.currentTime = ab.a;
  }, true);
  let speedAppliedFor = '';
  document.addEventListener('loadedmetadata', (e) => {
    const v = e.target;
    if (!(v instanceof HTMLVideoElement) || !onWatch() || $('#movie_player.ad-showing')) return;
    if (S.defaultSpeed !== 1 && speedAppliedFor !== watchId()) { v.playbackRate = S.defaultSpeed; speedAppliedFor = watchId(); }
  }, true);

  /* ---------- mini player ---------- */
  const MINI_W = { s: 280, m: 380, l: 520 };
  let mini = false, miniDismissed = false, miniBox = null;

  function containerEl() { return $('#player-container-outer') || $('#player-container') || $('#player'); }

  function setMini(on) {
    const player = $('#movie_player');
    if (!player || mini === on) return;
    mini = on;
    const cont = containerEl();
    if (on) {
      const r = cont?.getBoundingClientRect();
      if (cont && r) cont.style.minHeight = r.height + 'px';
      const w = MINI_W[S.miniSize] || 380;
      player.style.setProperty('--ytc-mini-w', w + 'px');
      player.classList.add('ytc-mini', 'ytc-' + S.miniCorner);
      miniBox = h('div', { class: 'ytc-mini-bar' },
        h('button', { title: 'Back to video', onclick: (e) => { e.stopPropagation(); window.scrollTo({ top: 0, behavior: 'smooth' }); } }, icon('exp')),
        h('span', { class: 'ytc-drag', title: 'Drag to move' }),
        h('button', { title: 'Close mini player', onclick: (e) => { e.stopPropagation(); video()?.pause(); miniDismissed = true; evaluateMini(); } }, icon('x')));
      player.append(miniBox);
      enableDrag(player, miniBox);
      liftAncestors(player, true);
    } else {
      if (cont) cont.style.minHeight = '';
      player.classList.remove('ytc-mini', 'ytc-br', 'ytc-bl', 'ytc-tr', 'ytc-tl');
      player.style.removeProperty('--ytc-mini-w');
      for (const p of ['left', 'top', 'right', 'bottom']) player.style.removeProperty(p);
      miniBox?.remove(); miniBox = null;
      liftAncestors(player, false);
    }
    window.dispatchEvent(new Event('resize'));
  }

  /* The player sits inside stacking contexts that rank below the recommendations column,
   * so a fixed mini player would be covered by it. Raise the player's ancestors up to
   * #primary (not the page header) while the mini player is on. */
  function liftAncestors(player, on) {
    for (let n = player.parentElement; n && n.id !== 'columns' && n.tagName !== 'YTD-WATCH-FLEXY' && n !== document.body; n = n.parentElement) {
      if (on) {
        n.setAttribute('data-ytc-lift', '');
        if (getComputedStyle(n).position === 'static') n.setAttribute('data-ytc-lift-pos', '');
      } else { n.removeAttribute('data-ytc-lift'); n.removeAttribute('data-ytc-lift-pos'); }
      if (n.id === 'primary') break;
    }
  }

  function enableDrag(player, handle) {
    const grip = $('.ytc-drag', handle);
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const r = player.getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      grip.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const x = Math.min(innerWidth - r.width, Math.max(0, ev.clientX - dx));
        const y = Math.min(innerHeight - r.height, Math.max(0, ev.clientY - dy));
        player.style.setProperty('left', x + 'px', 'important');
        player.style.setProperty('top', y + 'px', 'important');
        player.style.setProperty('right', 'auto', 'important');
        player.style.setProperty('bottom', 'auto', 'important');
      };
      const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); };
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up);
    });
  }

  function evaluateMini() {
    const flexy = $('ytd-watch-flexy');
    const cont = containerEl();
    let want = false;
    if (S.miniPlayer && onWatch() && flexy && cont && !flexy.hasAttribute('fullscreen') && !document.fullscreenElement) {
      const past = cont.getBoundingClientRect().bottom < 60;
      const comments = $('#comments');
      const atComments = S.miniTrigger === 'scroll' || (comments && comments.getBoundingClientRect().top < innerHeight * 0.9);
      if (!past) miniDismissed = false;
      want = past && atComments && !miniDismissed;
      if (!S.miniAutoClose && mini && !miniDismissed) want = true;
    }
    setMini(want);
  }
  let raf = 0;
  window.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; evaluateMini(); }); }, { passive: true });

  /* ---------- transcript: a Download button inside YouTube's own transcript panel ----------
   * YouTube no longer hands out caption files to pages, but the transcript panel always has the text.
   * The button only appears when that panel is open and has text, i.e. the video has captions. */
  const SEG = 'transcript-segment-view-model, ytd-transcript-segment-renderer';
  const TIME = /^\d+(:\d{2}){1,2}$/;
  const tsToSec = (s) => s.trim().split(':').reduce((a, n) => a * 60 + Number(n), 0);
  const srtTime = (s) => {
    const ms = Math.round(s * 1000);
    const p = (n, l = 2) => String(n).padStart(l, '0');
    return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
  };
  const FORMATS = [['txt-time', 'Transcript with timestamps', '.txt'], ['txt', 'Transcript only', '.txt'], ['srt', 'Subtitles', '.srt']];

  function readSegments(root) {
    return $$(SEG, root).map((s) => {
      if (s.tagName === 'YTD-TRANSCRIPT-SEGMENT-RENDERER') {
        return { start: tsToSec($('.segment-timestamp', s)?.textContent || '0:00'), text: $('.segment-text', s)?.textContent?.trim() || '' };
      }
      const stamp = $$('div', s).map((d) => d.textContent.trim()).find((t) => TIME.test(t)) || '0:00';
      return { start: tsToSec(stamp), text: $('span', s)?.textContent?.trim() || '' };
    }).filter((r) => r.text);
  }

  function formatCues(cues, fmt) {
    if (fmt === 'srt') return cues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join('\n');
    if (fmt === 'txt') return cues.map((c) => c.text).join('\n');
    return cues.map((c) => `[${fmtTime(c.start)}] ${c.text}`).join('\n');
  }

  function saveTranscript(panel, fmt) {
    const rows = readSegments(panel);
    if (!rows.length) return toast('No transcript text found for this video');
    const cues = rows.map((r, i) => ({ ...r, end: rows[i + 1]?.start ?? r.start + 3 }));
    download(`${safeName(pageTitle())}.${fmt === 'srt' ? 'srt' : 'txt'}`, new Blob([formatCues(cues, fmt)], { type: 'text/plain;charset=utf-8' }));
    toast('Transcript saved');
  }

  function transcriptButton(panel) {
    const wrap = h('div', { class: 'ytc-trw' });
    const menu = h('div', { class: 'ytc-tr-menu' }, FORMATS.map(([id, label, ext]) => h('button', {
      onclick: (e) => { e.stopPropagation(); wrap.classList.remove('open'); saveTranscript(panel, id); } }, h('span', {}, label), h('span', { class: 'ytc-ext' }, ext))));
    wrap.append(
      h('button', { class: 'ytc-tr-main', title: 'Download transcript', onclick: (e) => { e.stopPropagation(); saveTranscript(panel, S.transcriptFormat); } }, icon('dl'), 'Download'),
      h('button', { class: 'ytc-tr-more', 'aria-label': 'Choose format', onclick: (e) => { e.stopPropagation(); wrap.classList.toggle('open'); } }, '▾'),
      menu);
    return wrap;
  }

  /* ---------- AI features (Gemini via background.js; the key never touches the page) ----------
   * One card, four tabs. A tab only calls the model when clicked, so free-tier quota is spent on purpose,
   * and background.js caches results per video + task + model. */
  const AI_TABS = [['agent', 'Agent'], ['summary', 'Summary'], ['chapters', 'Chapters'], ['flashcards', 'Flashcards'], ['clickbait', 'Clickbait']];
  let ai;   /* { el, port, cues, state: {task: {status, text, res}}, tab, vid } */
  const closeAi = () => { ai?.port?.disconnect(); ai?.agent?.port?.disconnect(); ai?.el.remove(); ai = null; refreshToolbar?.(); };
  const seek = (t) => { const v = $('video'); if (v) { v.currentTime = t; v.play?.(); } };
  const tsBtn = (t) => h('button', { class: 'ytc-ts', title: 'Jump to this moment', onclick: () => seek(t) }, fmtTime(t));
  const csvCell = (x) => '"' + String(x).replace(/"/g, '""') + '"';

  function exportAnki(cards) {
    const url = location.href.split('&')[0];
    const rows = cards.map((c) => [c.question, c.answer, `${url}&t=${c.timestamp_seconds}s`, c.difficulty].map(csvCell).join(','));
    download(`${safeName(pageTitle())} flashcards.csv`, new Blob(['\ufeff' + rows.join('\n')], { type: 'text/csv;charset=utf-8' }));
    toast('Flashcards saved. In Anki: File, Import, and map the columns to Front, Back, Tags');
  }

  const meta = (m) => h('div', { class: 'ytc-sum-meta' }, `${m.model} · ${(m.latencyMs / 1000).toFixed(1)}s · ${m.attempts === 1 ? 'valid first try' : 'valid after retry'} · ${m.usage.inputTokens}+${m.usage.outputTokens} tokens${m.cached ? ' · from cache' : ''}`);
  const RENDER = {
    summary: (d) => [h('div', { class: 'ytc-sum-title' }, d.title), h('p', {}, d.summary),
      h('ul', { class: 'ytc-sum-pts' }, d.key_points.map((k) => h('li', {}, tsBtn(k.timestamp_seconds), ' ' + k.point))),
      h('div', { class: 'ytc-sum-tags' }, d.topics.map((t) => h('span', {}, t)))],
    chapters: (d) => [h('ul', { class: 'ytc-sum-pts' }, d.chapters.map((c) => h('li', {}, tsBtn(c.start_seconds), ' ' + c.title)))],
    flashcards: (d) => [
      h('div', { class: 'ytc-fc-bar' }, h('span', {}, `${d.cards.length} cards · click a card to flip`), h('button', { onclick: () => exportAnki(d.cards) }, 'Export for Anki (.csv)')),
      ...d.cards.map((c) => { const card = h('div', { class: 'ytc-fc', onclick: (e) => { if (!e.target.closest('.ytc-ts')) card.classList.toggle('flip'); } },
        h('div', { class: 'ytc-fc-top' }, h('span', { class: 'ytc-diff ytc-' + c.difficulty }, c.difficulty), tsBtn(c.timestamp_seconds)),
        h('div', { class: 'ytc-fc-q' }, c.question), h('div', { class: 'ytc-fc-a' }, c.answer)); return card; })],
    clickbait: (d) => [h('div', { class: 'ytc-cb' }, h('div', { class: 'ytc-cb-score ytc-' + d.verdict }, String(d.score)),
      h('div', {}, h('b', {}, d.verdict.replace('_', ' ')), h('div', { class: 'ytc-sum-status' }, '0 = honest title, 100 = clickbait'))),
      h('ul', { class: 'ytc-sum-pts' }, d.reasons.map((r) => h('li', {}, r))), h('div', { class: 'ytc-sum-status' }, 'Suggested honest title:'), h('div', { class: 'ytc-sum-title' }, d.honest_title)],
  };

  /* ---------- Agent tab: ask a question, watch each tool call and result ---------- */
  const EXAMPLES = [
    'How long will this video take me at 1.75x speed, and how many minutes do I save?',
    'Find where the main topic of the title is first explained, and tell me what is said there.',
    'How many times is the most important word of the title said, and how often is that per minute?',
  ];
  const videoInfo = () => ({ videoId: ai.vid, title: pageTitle(), channel: $('ytd-watch-metadata ytd-channel-name a')?.textContent.trim() || '',
    duration: $('video')?.duration || 0, cues: ai.cues });
  const pretty = (x) => JSON.stringify(x, null, 2);

  function agentPane() {
    if (ai.agent) return ai.agent.el;
    const steps = h('div', { class: 'ytc-ag-steps' });
    const input = h('textarea', { class: 'ytc-ag-q', rows: '2', placeholder: 'Ask about this video…' });
    const go = h('button', { class: 'ytc-retry', onclick: () => ask() }, 'Run agent');
    const save = h('button', { class: 'ytc-retry', onclick: () => saveLog() }, 'Download log');
    input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } });
    for (const ev of ['keyup', 'keypress']) input.addEventListener(ev, (e) => e.stopPropagation());
    const chips = h('div', { class: 'ytc-ag-ex' }, EXAMPLES.map((q) => h('button', { onclick: () => { input.value = q; input.focus(); } }, q)));
    const agent = ai.agent = { el: h('div', {}, chips, steps, input, h('div', { class: 'ytc-ag-bar' }, go, save)), history: [], logs: [], port: null };
    save.disabled = true;
    const add = (cls, ...kids) => { const n = h('div', { class: 'ytc-ag-' + cls }, ...kids); steps.append(n); n.scrollIntoView({ block: 'nearest' }); return n; };

    function ask() {
      const question = input.value.trim();
      if (!question || agent.port) return;
      input.value = '';
      chips.remove();
      add('user', question);
      const status = add('status', 'Thinking…');
      const video = videoInfo();
      const run = { question, video, model: '', events: [] };
      agent.logs.push(run);
      const port = agent.port = chrome.runtime.connect({ name: 'ytc-agent' });
      go.disabled = true;
      const finish = () => { status.remove(); agent.port = null; go.disabled = false; save.disabled = false; port.disconnect(); };
      port.onMessage.addListener((m) => {
        if (m.type === 'start') { run.model = m.model; run.system = m.system; return; }
        if (m.type === 'wait') { status.textContent = m.text; return; }
        if (m.type === 'done') { agent.history = m.history; return finish(); }
        run.events.push(m);
        if (m.type === 'llm') status.textContent = `LLM call ${m.n} answered`;
        else if (m.type === 'tool') {
          add('step', m.thought ? h('div', { class: 'ytc-ag-thought' }, `${m.n}. ${m.thought}`) : null,
            h('div', { class: 'ytc-ag-call' }, `→ ${m.name}(${JSON.stringify(m.args)})`),
            h('pre', { class: 'ytc-sum-raw' + (m.result.error ? ' ytc-ag-err' : '') }, pretty(m.result)));
          status.textContent = 'Thinking…';
          steps.append(status);
        } else if (m.type === 'answer') add('answer', m.answer);
        else if (m.type === 'error') { add('status', m.error); finish(); }
      });
      port.onDisconnect.addListener(() => { if (agent.port === port) { add('status', 'The connection to the extension was lost. Run the question again.'); finish(); } });
      port.postMessage({ type: 'ask', question, video, history: agent.history });
    }

    function saveLog() {
      const system = agent.logs.find((r) => r.system)?.system || '';
      const text = `# Agent log\n\n## System prompt (sent with every LLM call)\n\n\`\`\`\`\n${system}\n\`\`\`\`\n\n${agent.logs.map(formatLog).join('\n')}`;
      download(`agent-log ${safeName(pageTitle())}.md`, new Blob([text], { type: 'text/markdown;charset=utf-8' }));
    }
    return agent.el;
  }

  /* Same layout as formatLog in agent/loop.js (content scripts cannot import modules). */
  function formatLog({ question, video, model, events }) {
    const out = [`## Query: ${question}`, '', `Video: ${video.title} (https://youtu.be/${video.videoId})  `, `Model: ${model}`, ''];
    const block = (title, text) => out.push(`**${title}**`, '', '````', text, '````', '');
    for (const e of events) {
      if (e.type === 'llm') { out.push(`### LLM call ${e.n}`, ''); block('Sent (full history)', e.prompt); block('LLM response', e.response); }
      else if (e.type === 'tool') block(`Tool call: ${e.name}(${JSON.stringify(e.args)}) -> result`, pretty(e.result));
      else if (e.type === 'answer') block('Final answer', e.answer);
      else if (e.type === 'error') block('Error', e.error);
    }
    out.push(`Tools used: ${events.filter((e) => e.type === 'tool').map((e) => e.name).join(', ') || 'none'}`, '');
    return out.join('\n');
  }

  function aiRender() {
    if (!ai) return;
    ai.bar.replaceChildren(...AI_TABS.map(([id, label]) => h('button', { class: id === ai.tab ? 'a' : '', onclick: () => { ai.tab = id; if (id !== 'agent' && !ai.state[id]) aiRun(id); aiRender(); } }, label)));
    if (ai.tab === 'agent') { const pane = agentPane(); if (pane.parentNode !== ai.body) ai.body.replaceChildren(pane); return; }
    const st = ai.state[ai.tab];
    if (!st) return ai.body.replaceChildren(h('div', { class: 'ytc-sum-status' }, 'Starting…'));
    if (st.status === 'error') return ai.body.replaceChildren(h('div', { class: 'ytc-sum-status' }, st.text), h('button', { class: 'ytc-retry', onclick: () => aiRun(ai.tab, true) }, 'Try again'));
    if (st.status === 'stream') return ai.body.replaceChildren(h('div', { class: 'ytc-sum-status' }, st.attempt > 1 ? 'Fixing the reply (retry)…' : 'Streaming…'), h('pre', { class: 'ytc-sum-raw' }, st.text.slice(-1500)));
    const r = st.res;
    if (!r.ok) return ai.body.replaceChildren(h('div', { class: 'ytc-sum-status' }, 'The model did not return a valid reply after one retry.\n' + (r.errors.at(-1) || []).join('\n')), h('button', { class: 'ytc-retry', onclick: () => aiRun(ai.tab, true) }, 'Try again'));
    ai.body.replaceChildren(...RENDER[ai.tab](r.data), meta(r));
  }

  function aiRun(task, fresh = false) {
    ai.state[task] = { status: 'stream', text: '', attempt: 1 };
    ai.port.postMessage({ type: 'run', task, fresh, videoId: ai.vid, title: pageTitle(), cues: ai.cues });
    aiRender();
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  /* Reads the transcript without the viewer having to open it: opens YouTube's panel, reads it, and closes it again. */
  async function getCues() {
    let panel = openTranscriptPanel(), opened = false;
    if (!panel) {
      if (!hasTranscript()) return null;
      opened = true;
      await toggleTranscript();
      for (let i = 0; i < 30 && !(panel = openTranscriptPanel()); i++) await sleep(200);
      if (panel) await sleep(300);
    }
    if (!panel) return null;
    const cues = readSegments(panel);
    if (opened) $('#visibility-button button, button[aria-label^="Close"]', panel)?.click();
    return cues;
  }
  async function toggleAi() {
    if (ai) { closeAi(); refreshToolbar(); return; }
    if (!hasTranscript()) return toast('This video has no transcript, so the AI tools have nothing to read');
    toast('Reading the transcript…');
    const cues = await getCues();
    if (!cues?.length) return toast('Could not read the transcript for this video');
    summarize(cues);
    refreshToolbar();
  }

  function summarize(cues, startTab = 'agent') {
    closeAi();
    const bar = h('div', { class: 'ytc-ai-tabs' }), body = h('div', { class: 'ytc-sum-body' });
    const el = h('div', { class: 'ytc-sum' }, h('div', { class: 'ytc-sum-head' }, h('b', {}, '✦ AI tools'), h('button', { 'aria-label': 'Close', onclick: closeAi }, icon('x'))), bar, body);
    const host = $('#secondary-inner') || $('#secondary');   /* top of the right sidebar, like option 2 in the mockups */
    if (host && host.getClientRects().length) { el.classList.add('side'); host.prepend(el); } else document.body.append(el);
    const port = chrome.runtime.connect({ name: 'ytc-llm' });
    ai = { el, port, bar, body, cues, state: {}, tab: startTab, vid: watchId() };
    port.onMessage.addListener((m) => {
      if (!ai) return;
      if (m.type === 'chunk') ai.state[m.task] = { status: 'stream', text: m.text, attempt: m.attempt };
      else if (m.type === 'done') ai.state[m.task] = { status: 'done', res: m };
      else if (m.type === 'error') ai.state[m.task] = { status: 'error', text: m.error };
      if (m.task === ai.tab) aiRender();
    });
    if (startTab === 'agent') aiRender(); else aiRun(startTab);
  }

  const PANELS = 'ytd-engagement-panel-section-list-renderer';
  const openTranscriptPanel = () => $$(PANELS).find((p) => p.getAttribute('visibility') === 'ENGAGEMENT_PANEL_VISIBILITY_EXPANDED'
    && $(SEG, p)?.getClientRects().length);
  const showTranscriptButton = () => $$('button').find((b) => !b.closest('.ytc-tb') && b.getClientRects().length && /show transcript/i.test(b.getAttribute('aria-label') || b.textContent));
  /* The transcript panels exist in the page only for videos that have captions. */
  const hasTranscript = () => !!($('[target-id="PAmodern_transcript_view"], [target-id="engagement-panel-searchable-transcript"]')
    || $(SEG) || showTranscriptButton());

  /* Shortcut for the buried "Show transcript" link: opens the panel, or closes it if it is open. */
  async function toggleTranscript() {
    const open = openTranscriptPanel();
    if (open) { $('#visibility-button button, button[aria-label^="Close"]', open)?.click(); return; }
    if (!hasTranscript()) return toast('This video has no transcript');
    const exp = $('#expand');
    if (exp?.getClientRects().length) { exp.click(); await new Promise((r) => setTimeout(r, 450)); }
    const btn = showTranscriptButton();
    if (btn) btn.click(); else toast('Could not find YouTube’s transcript button on this page');
    refreshToolbar();
  }

  function syncTranscriptButton() {
    for (const panel of $$('ytd-engagement-panel-section-list-renderer')) {
      const header = $('ytd-engagement-panel-title-header-renderer #header', panel);
      const mine = $('.ytc-trw', panel);
      const want = S.transcript && header && panel.getAttribute('visibility') === 'ENGAGEMENT_PANEL_VISIBILITY_EXPANDED'
        && $(SEG, panel)?.getClientRects().length;
      if (want && !mine) header.insertBefore(transcriptButton(panel), $('#visibility-button', header));
      else if (!want && mine) mine.remove();
    }
  }
  document.addEventListener('click', (e) => { if (!e.target.closest?.('.ytc-trw')) $$('.ytc-trw.open').forEach((w) => w.classList.remove('open')); });

  /* ---------- page-level options ---------- */
  let autoplayDone = '';
  function syncPageOptions() {
    if (watchId() !== currentId) { currentId = watchId(); ab.a = ab.b = null; autoplayDone = ''; miniDismissed = false; if (ai) closeAi(); }
    const root = document.documentElement;
    const flags = { shorts: S.hideShorts, mixes: S.hideMixes, comments: S.hideComments, promos: S.hidePromos };
    for (const [k, v] of Object.entries(flags)) root.toggleAttribute('data-ytc-hide-' + k, !!v);
    if (S.stopAutoplay && onWatch() && autoplayDone !== watchId()) {
      const t = $('.ytp-autonav-toggle-button[aria-checked="true"]');
      if (t) { t.click(); autoplayDone = watchId(); }
    }
  }

  /* ---------- scan loop ---------- */
  let scanTimer = 0;
  const stats = { seen: 0, matched: 0 };
  let lastStats = '';
  function scan() {
    scanTimer = 0;
    syncPageOptions();
    stats.seen = stats.matched = 0;
    for (const el of $$(ITEM)) if (!el.parentElement?.closest(ITEM)) processItem(el);
    const s = JSON.stringify(stats);
    if (s !== lastStats) { lastStats = s; chrome.storage.local.set({ wlStats: { ...stats, time: Date.now() } }); }
    syncMenu();
    syncTranscriptButton();
    syncToolbar();
    evaluateMini();
  }
  function scheduleScan() { if (!scanTimer) scanTimer = setTimeout(scan, 200); }
  new MutationObserver(scheduleScan).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('yt-navigate-finish', () => { scheduleScan(); loadWatchLater(false); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) loadWatchLater(false); });
  document.addEventListener('click', (e) => {
    if (toolsOpen && !e.target.closest?.('.ytc-menu')) { $('.ytc-menu')?.classList.remove('open'); toolsOpen = false; }
  });

  /* ---------- requests from the Watch Later manager page ---------- */
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg?.ytc === 'ping') { reply({ ok: true }); return; }
    if (msg?.ytc === 'wl-edit') {
      bridge('edit', { action: msg.action, ids: msg.ids }).then((r) => {
        if (r.ok) { for (const id of msg.ids) msg.action === 'remove' ? wl.delete(id) : wl.add(id); saveWlCache(); scheduleScan(); }
        reply(r);
      });
      return true;
    }
  });

  /* The manager page asks for the list over a port so it can show rows as each page arrives. */
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== 'wl-stream') return;
    let open = true;
    port.onDisconnect.addListener(() => { open = false; });
    port.onMessage.addListener(async (msg) => {
      if (msg?.ytc !== 'fetch') return;
      const send = (m) => { if (open) { try { port.postMessage(m); } catch { open = false; } } };
      const r = await bridge('fetchWL', {}, (p) => send({ type: 'progress', items: p.items, loaded: p.loaded, total: p.total }));
      if (!r.ok) return send({ type: 'error', error: r.error });
      wl = new Set(r.ids);
      chrome.storage.local.set({ wlCache: { ids: r.ids, time: Date.now() }, wlError: '' });
      await storeItems(r.items);
      scheduleScan();
      send({ type: 'done', count: r.items.length });
    });
  });

  /* ---------- start ---------- */
  chrome.storage.local.get('settings').then(({ settings }) => {
    S = { ...DEFAULTS, ...settings };
    scan();
    loadWatchLater(false);
  });
  chrome.storage.onChanged.addListener((ch) => {
    if (ch.settings) {
      const old = S;
      S = { ...DEFAULTS, ...ch.settings.newValue };
      if (old.miniSize !== S.miniSize || old.miniCorner !== S.miniCorner) setMini(false);
      scan();
    }
    if (ch.wlRefresh) loadWatchLater(true);
  });
  setInterval(refreshToolbar, 2000);
})();
