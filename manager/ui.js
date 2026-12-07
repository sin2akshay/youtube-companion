/* DOM building only. No state lives here. */
import { fmtDur, fmtTotal } from './model.js';

export function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter((x) => x != null && x !== false));
  return e;
}

export const $ = (s, r = document) => r.querySelector(s);

/* replaceChildren that skips false/null (from `cond && element`) instead of printing them */
const fill = (container, ...kids) => container.replaceChildren(...kids.flat().filter((x) => x != null && x !== false));

export function row(item, { total, selected, number, onToggle, onRemove }) {
  const url = `https://www.youtube.com/watch?v=${item.id}&list=WL`;
  const meta = [item.channel, item.views && `${item.views} views`, item.published].filter(Boolean).join(' · ');
  const oldish = item.pos <= total * 0.25;
  return h('div', { class: 'row' + (selected ? ' sel' : '') + (item.playable ? '' : ' gone'), 'data-id': item.id },
    h('input', { type: 'checkbox', checked: selected ? '' : null, 'aria-label': `Select ${item.title}`, onchange: (e) => onToggle(item.id, e.target.checked) }),
    h('a', { class: 'thumb', href: url, target: '_blank', rel: 'noopener', tabindex: '-1', 'aria-hidden': 'true' },
      item.playable && h('img', { src: `https://i.ytimg.com/vi/${item.id}/mqdefault.jpg`, loading: 'lazy', alt: '' }),
      item.secs > 0 && h('span', { class: 'dur' }, fmtDur(item.secs)),
      item.watched > 0 && h('span', { class: 'prog' }, h('i', { style: `width:${Math.min(100, item.watched)}%` }))),
    h('div', { class: 'info' },
      h('a', { class: 'title', href: url, target: '_blank', rel: 'noopener' }, number ? `${number}. ${item.title}` : item.title,
        !item.playable && h('span', { class: 'tag' }, 'Unavailable')),
      h('div', { class: 'meta' }, meta),
      h('span', { class: 'pos' + (oldish ? ' old' : ''), title: 'Position in your list. #1 is the video you saved first; the highest number was saved most recently.' },
        `#${item.pos.toLocaleString()} of ${total.toLocaleString()}`)),
    h('button', { class: 'pill rm', onclick: () => onRemove(item) }, 'Remove'));
}

export function chips(container, filters, counts, activeId, onPick, extra) {
  container.replaceChildren(...[...(extra || []), ...filters].filter((f) => !f.hideIfEmpty || counts[f.id] > 0).map((f) =>
    h('button', { class: 'chip' + (f.id === activeId ? ' on' : ''), onclick: () => onPick(f.id) },
      f.label, h('small', {}, (counts[f.id] ?? 0).toLocaleString()))));
}

export function stats(container, items, shown, loading, total) {
  const secs = items.reduce((s, i) => s + i.secs, 0);
  if (!items.length && loading) { fill(container, h('h2', {}, 'Your list'), h('div', { class: 'sub' }, 'Loading…')); return; }
  fill(container,
    h('h2', {}, 'Your list'),
    h('div', { class: 'big' }, `${items.length.toLocaleString()}${total && total > items.length ? ' of ' + total.toLocaleString() : ''} videos`),
    h('div', { class: 'sub' }, `${fmtTotal(secs)} to watch it all`),
    shown !== items.length && h('div', { class: 'sub' }, `Showing ${shown.toLocaleString()}`));
}

export function budget(container, { minutes, plan, onPick, onClear, onOpen }) {
  const input = h('input', { type: 'number', min: '5', max: '1440', value: String(minutes), 'aria-label': 'Minutes available' });
  const go = () => onPick(Math.max(5, Number(input.value) || 30));
  fill(container,
    h('h2', {}, 'Fill my time'),
    h('div', { class: 'sub' }, 'Pick videos that fit the minutes you have, in the current order of the list.'),
    h('div', { class: 'budget-row' }, [15, 30, 60, 120].map((m) => h('button', { class: 'chip', onclick: () => { input.value = m; go(); } }, `${m} min`))),
    h('div', { class: 'budget-row' }, input, h('span', { class: 'sub' }, 'min'), h('button', { class: 'pill inv', onclick: go }, 'Pick videos')),
    plan && h('div', { class: 'sub' }, `${plan.items.length} videos, ${fmtTotal(plan.secs)}. Shown in the list as “Watch plan”.`),
    plan && h('div', { class: 'budget-row' },
      h('button', { class: 'pill', onclick: onOpen }, 'Open first video'),
      h('button', { class: 'pill', onclick: onClear }, 'Clear plan')));
}

export function selbar(container, { count, secs, shownCount, onAll, onClear, onRemove }) {
  container.hidden = count === 0;
  if (!count) return;
  fill(container,
    h('span', { class: 'grow' }, `${count.toLocaleString()} selected · ${fmtTotal(secs)}`),
    h('button', { class: 'pill', onclick: onAll }, `Select all shown (${shownCount.toLocaleString()})`),
    h('button', { class: 'pill', onclick: onClear }, 'Clear'),
    h('button', { class: 'pill inv', onclick: onRemove }, 'Remove selected'));
}
