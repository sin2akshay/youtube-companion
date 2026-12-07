/* Talks to YouTube through a youtube.com tab: that tab's content script holds the
 * signed-in session. The manager page never sees cookies or tokens. */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const send = (tabId, msg) => new Promise((res) => {
  chrome.tabs.sendMessage(tabId, msg, (r) => res(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message } : r));
});

let tabId = null;
let openedByUs = null;

async function ping(id) { return (await send(id, { ytc: 'ping' }))?.ok === true; }

async function getTab(report) {
  if (tabId != null && await ping(tabId)) return tabId;
  report?.('Connecting to YouTube…');
  for (const t of await chrome.tabs.query({ url: 'https://www.youtube.com/*' })) {
    if (await ping(t.id)) return (tabId = t.id);
  }
  report?.('Opening YouTube in the background…');
  const t = await chrome.tabs.create({ url: 'https://www.youtube.com/', active: false });
  openedByUs = t.id;
  for (let i = 0; i < 60; i++) { if (await ping(t.id)) return (tabId = t.id); await sleep(400); }
  throw new Error('Could not reach YouTube. Open youtube.com in a tab while signed in, then try again.');
}
addEventListener('pagehide', () => { if (openedByUs != null) chrome.tabs.remove(openedByUs).catch(() => {}); });

export async function loadCache() {
  const { wlItems, wlFirstSeen } = await chrome.storage.local.get(['wlItems', 'wlFirstSeen']);
  return { items: wlItems?.items || [], time: wlItems?.time || 0, firstSeen: wlFirstSeen || {} };
}

/* Fetch the whole list. onProgress gets { items (everything so far), loaded, total } after every page of 100. */
export async function refresh(onProgress, report) {
  const id = await getTab(report);
  report?.('Reading your list…');
  const port = chrome.tabs.connect(id, { name: 'wl-stream' });
  const sofar = [];
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('YouTube took too long to answer. Try Refresh.')), 180000);
    port.onMessage.addListener((m) => {
      if (m.type === 'progress') { sofar.push(...m.items); onProgress?.({ items: sofar.slice(), loaded: m.loaded, total: m.total }); }
      else if (m.type === 'done') { clearTimeout(timer); resolve(); }
      else if (m.type === 'error') { clearTimeout(timer); reject(new Error(m.error)); }
    });
    port.onDisconnect.addListener(() => { clearTimeout(timer); reject(new Error(chrome.runtime.lastError?.message || 'The YouTube tab was closed')); });
    port.postMessage({ ytc: 'fetch' });
  });
  try { port.disconnect(); } catch { /* already closed */ }
  return loadCache();   /* the content script has stored the final list and first-seen dates */
}

export async function persist(items) {
  await chrome.storage.local.set({ wlItems: { items, time: Date.now() } });
}

async function edit(action, ids) {
  const r = await send(await getTab(), { ytc: 'wl-edit', action, ids });
  if (!r?.ok) throw new Error(r?.error || 'YouTube did not answer');
  return r;
}
export const removeIds = (ids) => edit('remove', ids);
export const addIds = (ids) => edit('add', ids);
