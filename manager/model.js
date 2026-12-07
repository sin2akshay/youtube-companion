/* Pure data logic for the Watch Later manager: no DOM, no Chrome APIs.
 * Keep it that way so later features (for example LLM-based grouping or
 * summaries) can plug in new filters, sorts and picks without touching the UI. */

const pad = (n) => String(n).padStart(2, '0');

export const fmtDur = (secs) => {
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60), s = secs % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
};

export const fmtTotal = (secs) => {
  const h = Math.floor(secs / 3600), m = Math.round((secs % 3600) / 60);
  return h ? `${h.toLocaleString()} h ${m} min` : `${m} min`;
};

/* "7 yr ago", "3 mo ago", "Streamed 2 wk ago" -> approximate age in days (null if unknown) */
const UNIT_DAYS = { second: 0, sec: 0, minute: 0, min: 0, hour: 0, hr: 0, day: 1, week: 7, wk: 7, month: 30, mo: 30, year: 365, yr: 365 };
export function publishedDays(text) {
  const m = /(\d+)\s*(second|sec|minute|min|hour|hr|day|week|wk|month|mo|year|yr)s?\b/i.exec(text || '');
  return m ? Number(m[1]) * UNIT_DAYS[m[2].toLowerCase()] : null;
}

/* ---- filters: one is active at a time; each is a predicate over an item ---- */
export const FILTERS = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'watched', label: 'Watched (80%+)', test: (i) => i.watched >= 80 },
  { id: 'unavailable', label: 'Unavailable or private', test: (i) => !i.playable },
  { id: 'long', label: 'Over 1 hour', test: (i) => i.secs > 3600 },
  { id: 'old-upload', label: 'Uploaded over a year ago', test: (i) => (publishedDays(i.published) ?? -1) > 365 },
  { id: 'oldest', label: 'First 100 saved', test: (i) => i.pos <= 100 },
  { id: 'tracked-year', label: 'In list for over a year',
    test: (i, ctx) => !!ctx.firstSeen[i.id] && Date.now() - ctx.firstSeen[i.id] > 365 * 864e5, hideIfEmpty: true },
];

/* ---- sorts ---- */
const days = (i) => publishedDays(i.published);
const byNullable = (get, dir) => (a, b) => {
  const x = get(a), y = get(b);
  if (x == null && y == null) return 0;
  if (x == null) return 1;
  if (y == null) return -1;
  return dir * (x - y);
};
export const SORTS = [
  { id: 'newest', label: 'Recently saved first', cmp: (a, b) => b.pos - a.pos },
  { id: 'oldest', label: 'Longest in list first', cmp: (a, b) => a.pos - b.pos },
  { id: 'longest', label: 'Longest video', cmp: (a, b) => b.secs - a.secs },
  { id: 'shortest', label: 'Shortest video', cmp: (a, b) => (a.secs || Infinity) - (b.secs || Infinity) },
  { id: 'channel', label: 'Channel A to Z', cmp: (a, b) => a.channel.localeCompare(b.channel) || b.pos - a.pos },
  { id: 'upload-new', label: 'Uploaded most recently', cmp: byNullable(days, 1) },
  { id: 'upload-old', label: 'Uploaded longest ago', cmp: byNullable(days, -1) },
  { id: 'title', label: 'Title A to Z', cmp: (a, b) => a.title.localeCompare(b.title) },
];

export function search(items, q) {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return items;
  return items.filter((i) => {
    const hay = (i.title + ' ' + i.channel).toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
}

export function view(items, { query, filterId, sortId, firstSeen }) {
  const filter = FILTERS.find((f) => f.id === filterId) || FILTERS[0];
  const sort = SORTS.find((s) => s.id === sortId) || SORTS[0];
  const ctx = { total: items.length, firstSeen };
  return search(items.filter((i) => filter.test(i, ctx)), query).slice().sort(sort.cmp);
}

export const filterCounts = (items, firstSeen) => {
  const ctx = { total: items.length, firstSeen };
  return Object.fromEntries(FILTERS.map((f) => [f.id, items.filter((i) => f.test(i, ctx)).length]));
};

export const totalSecs = (items) => items.reduce((s, i) => s + i.secs, 0);

/* Time budget: walk the list in its current order and keep each playable video
 * that still fits in the minutes you have. */
export function fillBudget(items, minutes) {
  let left = minutes * 60;
  const picked = [];
  for (const i of items) {
    if (i.playable && i.secs > 0 && i.secs <= left) { picked.push(i); left -= i.secs; }
  }
  return picked;
}
