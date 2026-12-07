/* Runs in the page's own JavaScript world so it can read YouTube's config and
 * make authenticated calls the same way the YouTube web app does.
 * content.js talks to it with window.postMessage. */
(() => {
  'use strict';
  const cfg = (k) => window.ytcfg?.get?.(k);

  const waitForCfg = async () => {
    for (let i = 0; i < 100; i++) {
      if (cfg('INNERTUBE_CONTEXT')) return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  };

  const sha1 = async (s) => {
    const b = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
    return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  };
  const cookie = (n) => document.cookie.match(new RegExp('(?:^|; )' + n + '=([^;]*)'))?.[1];

  async function innertube(endpoint, body) {
    if (!(await waitForCfg())) throw new Error('YouTube config not ready');
    const context = cfg('INNERTUBE_CONTEXT');
    const headers = {
      'Content-Type': 'application/json',
      'X-Goog-AuthUser': String(cfg('SESSION_INDEX') ?? 0),
      'X-Origin': location.origin,
      'X-Youtube-Client-Name': String(cfg('INNERTUBE_CONTEXT_CLIENT_NAME') ?? 1),
      'X-Youtube-Client-Version': cfg('INNERTUBE_CONTEXT_CLIENT_VERSION') || context.client.clientVersion,
    };
    if (context.client.visitorData) headers['X-Goog-Visitor-Id'] = context.client.visitorData;
    const page = cfg('DELEGATED_SESSION_ID');
    if (page) headers['X-Goog-PageId'] = page;
    const ts = Math.floor(Date.now() / 1000);
    const parts = [];
    for (const [label, name] of [['SAPISIDHASH', 'SAPISID'], ['SAPISID1PHASH', '__Secure-1PAPISID'], ['SAPISID3PHASH', '__Secure-3PAPISID']]) {
      const sid = cookie(name) || (name === 'SAPISID' ? cookie('__Secure-3PAPISID') : null);
      if (sid) parts.push(`${label} ${ts}_${await sha1(`${ts} ${sid} ${location.origin}`)}`);
    }
    if (!parts.length) throw new Error('Not signed in to YouTube');
    headers.Authorization = parts.join(' ');
    const key = cfg('INNERTUBE_API_KEY');
    const res = await fetch(`/youtubei/v1/${endpoint}?prettyPrint=false${key ? '&key=' + key : ''}`, {
      method: 'POST', credentials: 'include', headers, body: JSON.stringify({ context, ...body }),
    });
    if (!res.ok) throw new Error(`${endpoint} failed (${res.status})`);
    return res.json();
  }

  /* The token sits at continuationEndpoint.continuationCommand or, in newer
   * responses, inside commandExecutorCommand.commands[]. Search the whole renderer. */
  function findToken(node) {
    if (!node || typeof node !== 'object') return null;
    if (node.continuationCommand?.token) return node.continuationCommand.token;
    for (const k in node) { const t = findToken(node[k]); if (t) return t; }
    return null;
  }

  /* Collect video ids and the next continuation token from any browse response. */
  function parseRenderer(r) {
    const title = r.title?.runs?.[0]?.text || r.title?.simpleText || '';
    const info = (r.videoInfo?.runs || []).map((x) => x.text).join('').split('•').map((s) => s.trim());
    const watched = r.thumbnailOverlays?.find((o) => o.thumbnailOverlayResumePlaybackRenderer)?.thumbnailOverlayResumePlaybackRenderer?.percentDurationWatched || 0;
    return {
      id: r.videoId, title, channel: r.shortBylineText?.runs?.[0]?.text || '',
      secs: Number(r.lengthSeconds) || 0, views: info[0] || '', published: info[1] || '',
      watched, pos: Number(r.index?.simpleText) || 0,
      playable: r.isPlayable !== false && !/^\[(Private|Deleted) video\]$/i.test(title),
    };
  }

  function collect(node, ids, tokens, items) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const n of node) collect(n, ids, tokens, items); return; }
    if (node.playlistVideoRenderer?.videoId) { ids.add(node.playlistVideoRenderer.videoId); items?.push(parseRenderer(node.playlistVideoRenderer)); }
    const lv = node.lockupViewModel;
    if (lv?.contentId && /VIDEO/.test(lv.contentType || '') && lv.contentId.length === 11) ids.add(lv.contentId);
    if (node.watchEndpoint?.videoId && !node.watchEndpoint.playlistId?.startsWith('RD')) ids.add(node.watchEndpoint.videoId);
    if (node.continuationItemRenderer) { const tok = findToken(node.continuationItemRenderer); if (tok) tokens.push(tok); }
    for (const k in node) collect(node[k], ids, tokens, items);
  }

  /* The list comes in pages of 100 that must be fetched one after another, so report
   * every page as it arrives (onPage) and let the UI show rows straight away. */
  async function fetchWatchLater(onPage) {
    const ids = new Set();
    const all = [];
    let total = 0;
    let data = await innertube('browse', { browseId: 'VLWL' });
    total = Number(String(find1(data, (o) => o.stats)?.stats?.[0]?.runs?.[0]?.text || '').replace(/[^\d]/g, '')) || 0;
    for (let page = 0; page < 60; page++) {
      const tokens = [];
      const pageItems = [];
      collect(data, ids, tokens, pageItems);
      for (const i of pageItems) { if (!i.pos) i.pos = all.length + 1; all.push(i); }
      onPage?.({ items: pageItems, loaded: all.length, total: Math.max(total, all.length) });
      if (!tokens.length) break;
      data = await innertube('browse', { continuation: tokens[tokens.length - 1] });
    }
    const seen = new Set();
    const unique = all.filter((i) => !seen.has(i.id) && seen.add(i.id));
    return { ids: [...ids], items: unique, total: unique.length };
  }

  function find1(node, test) {
    if (!node || typeof node !== 'object') return null;
    if (test(node)) return node;
    for (const k in node) { const r = find1(node[k], test); if (r) return r; }
    return null;
  }

  /* action: 'remove' | 'add'; ids: one or many video ids, sent in batches */
  async function editWatchLater(action, ids) {
    for (let i = 0; i < ids.length; i += 40) {
      const actions = ids.slice(i, i + 40).map((id) => action === 'remove'
        ? { action: 'ACTION_REMOVE_VIDEO_BY_VIDEO_ID', removedVideoId: id }
        : { action: 'ACTION_ADD_VIDEO', addedVideoId: id });
      const r = await innertube('browse/edit_playlist', { playlistId: 'WL', actions });
      if (r.status && r.status !== 'STATUS_SUCCEEDED') throw new Error('YouTube said ' + r.status);
    }
  }

  const handlers = {
    fetchWL: async (m) => fetchWatchLater(m.stream ? (p) => window.postMessage({ src: 'ytc-bridge-progress', reqId: m.reqId, ...p }, '*') : null),
    edit: async (m) => { await editWatchLater(m.action, m.ids || [m.id]); return {}; },
  };

  window.addEventListener('message', async (e) => {
    const m = e.data;
    if (e.source !== window || m?.src !== 'ytc-content' || !handlers[m.type]) return;
    let reply;
    try { reply = { ok: true, ...(await handlers[m.type](m)) }; }
    catch (err) { reply = { ok: false, error: String(err.message || err) }; }
    window.postMessage({ src: 'ytc-bridge', reqId: m.reqId, ...reply }, '*');
  });
})();
