/* The agent's custom tools. Each has a name, a described schema (sent to the model) and run(args, video).
 * `video` = { videoId, title, channel, duration, cues: [{ start, text }] }.
 * Errors say what was wrong AND what to do instead, so the model can fix its next call. */
import { evaluate } from './calc.js';

export const clock = (s) => {
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};
const toSeconds = (v) => {
  if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return v;
  const s = String(v ?? '').trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  if (/^\d+(:\d{1,2}){1,2}$/.test(s)) return s.split(':').reduce((t, p) => t * 60 + Number(p), 0);
  return NaN;
};
const endOf = (video) => video.duration || (video.cues.at(-1)?.start ?? 0);
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const MAX_MATCHES = 15, MAX_SEGMENT = 600;

export const TOOLS = {
  get_video_info: {
    description: 'Facts about the open video, computed from the page: title, channel, duration, transcript word count and speaking speed.',
    parameters: { type: 'object', properties: {}, required: [] },
    run(_args, video) {
      const words = video.cues.reduce((n, c) => n + c.text.split(/\s+/).filter(Boolean).length, 0);
      const secs = endOf(video);
      return { title: video.title, channel: video.channel || 'unknown', duration_seconds: Math.round(secs), duration: clock(secs),
        transcript_lines: video.cues.length, transcript_words: words, words_per_minute: secs ? Math.round(words / (secs / 60)) : null };
    },
  },
  search_transcript: {
    description: 'Find every transcript line containing a word or short phrase. Returns the exact count and the timestamps. Use it to locate where something is said.',
    parameters: { type: 'object', properties: { query: { type: 'string', description: 'One word or a short phrase, for example "flour"' } }, required: ['query'] },
    run({ query }, video) {
      const q = String(query ?? '').trim();
      if (q.length < 2) return { error: '"query" must be a word or phrase of at least 2 characters. Example: {"query":"flour"}.' };
      const re = new RegExp(`(?<![\\p{L}\\p{N}])${escape(q)}`, 'giu');
      let total = 0;
      const hits = [];
      for (const c of video.cues) { const n = c.text.match(re)?.length || 0; if (n) { total += n; hits.push({ time: clock(c.start), seconds: Math.floor(c.start), text: c.text }); } }
      if (!hits.length) return { error: `"${q}" is not in the transcript. Try a single shorter word or a synonym, or read a time range with get_transcript_segment.` };
      return { query: q, total_mentions: total, matching_lines: hits.length, matches: hits.slice(0, MAX_MATCHES),
        ...(hits.length > MAX_MATCHES && { note: `Only the first ${MAX_MATCHES} matching lines are listed.` }) };
    },
  },
  get_transcript_segment: {
    description: `Read what is said between two times (at most ${MAX_SEGMENT} seconds per call).`,
    parameters: { type: 'object', properties: {
      start: { type: 'string', description: 'Start time as seconds or m:ss, for example "1:30"' },
      end: { type: 'string', description: 'End time as seconds or m:ss, later than start' } }, required: ['start', 'end'] },
    run({ start, end }, video) {
      const a = toSeconds(start), b = toSeconds(end), total = endOf(video);
      if (Number.isNaN(a) || Number.isNaN(b)) return { error: `start and end must be seconds or m:ss. You sent start="${start}", end="${end}".` };
      if (b <= a) return { error: `end (${clock(b)}) must be later than start (${clock(a)}).` };
      if (a > total) return { error: `start ${clock(a)} is after the video ends (${clock(total)}). Pick a time inside the video.` };
      if (b - a > MAX_SEGMENT) return { error: `That range is ${Math.round(b - a)} seconds. Ask for at most ${MAX_SEGMENT} seconds per call and read the rest with another call.` };
      const lines = video.cues.filter((c) => c.start >= a && c.start < b);
      if (!lines.length) return { error: `Nothing is said between ${clock(a)} and ${clock(b)}. Try a wider range.` };
      return { from: clock(a), to: clock(b), text: lines.map((c) => `[${clock(c.start)}] ${c.text}`).join('\n') };
    },
  },
  calculate: {
    description: 'Exact arithmetic. Accepts + - * / % ^, brackets, m:ss times (read as seconds), sqrt, exp, ln, log10, abs, round, floor, ceil, min, max, sum, avg, pi, e.',
    parameters: { type: 'object', properties: { expression: { type: 'string', description: 'For example "(12:30 - 4:15) / 1.5" or "exp(1)+exp(2)"' } }, required: ['expression'] },
    run({ expression }) {
      if (!String(expression ?? '').trim()) return { error: '"expression" is required. Example: {"expression":"750/1.5"}.' };
      try { return { expression, result: Number(evaluate(expression).toPrecision(12)) }; }
      catch (e) { return { error: `Cannot calculate "${expression}": ${e.message}. Send plain arithmetic only, without words or units.` }; }
    },
  },
};

export function runTool(name, args, video) {
  if (!Object.hasOwn(TOOLS, name)) return { error: `There is no tool called "${name}". Available tools: ${Object.keys(TOOLS).join(', ')}.` };
  const { parameters } = TOOLS[name];
  const missing = parameters.required.filter((k) => args?.[k] === undefined || args[k] === '');
  if (missing.length) return { error: `${name} is missing ${missing.map((k) => `"${k}"`).join(' and ')}. Its schema is ${JSON.stringify(parameters)}.` };
  try { return TOOLS[name].run(args || {}, video); }
  catch (e) { return { error: `${name} failed: ${e.message}. Check the arguments and try again, or use another tool.` }; }
}
