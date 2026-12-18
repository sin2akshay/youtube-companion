// Run: node tests/test_llm.mjs   (no network, no key: Gemini is mocked)
import assert from 'node:assert/strict';
import { validate, extractJson } from '../llm/validate.js';
import { streamGemini } from '../llm/gemini.js';
import { runStructured } from '../llm/pipeline.js';
import { SUMMARY_SCHEMA, buildPrompt, checkAgainstVideo } from '../llm/summarize.js';

const cues = [{ start: 0, text: 'Welcome to the video about sourdough.' }, { start: 65, text: 'Feed your starter twice a day.' }, { start: 190, text: 'Bake at 230 degrees.' }];
const good = { title: 'Sourdough basics', summary: 'A beginner guide to keeping a starter alive and baking a first loaf at high heat.', key_points: [{ timestamp_seconds: 0, point: 'Intro to sourdough' }, { timestamp_seconds: 65, point: 'Feed starter twice daily' }, { timestamp_seconds: 190, point: 'Bake at 230C' }], topics: ['baking'] };

/* Mock Gemini: replies come from a queue, sent as SSE in small pieces to exercise streaming. */
function mockFetch(replies, seen = []) {
  return async (url, init) => {
    seen.push({ url, init });
    const next = replies.shift();
    if (next.status) return { ok: false, status: next.status, text: async () => JSON.stringify({ error: { message: next.message } }) };
    const text = next.text, mid = Math.floor(text.length / 2);
    const ev = (t, u) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }], ...(u ? { usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50 } } : {}) })}\r\n\r\n`;
    const body = ev(text.slice(0, mid)) + ev(text.slice(mid), true);
    const bytes = new TextEncoder().encode(body);
    let sent = false;
    return { ok: true, body: { getReader: () => ({ read: async () => (sent ? { done: true } : (sent = true, { done: false, value: bytes })) }) } };
  };
}
const caller = (fetchImpl) => (prompt, onChunk) => streamGemini({ apiKey: 'k', model: 'm', prompt, onChunk, fetchImpl });

// validator
assert.deepEqual(validate(SUMMARY_SCHEMA, good), []);
assert.ok(validate(SUMMARY_SCHEMA, { ...good, key_points: [] }).some((e) => /at least 3/.test(e)));
assert.ok(validate(SUMMARY_SCHEMA, { title: 'x' }).some((e) => /summary: required/.test(e)));
assert.ok(validate(SUMMARY_SCHEMA, { ...good, extra: 1 }).some((e) => /unexpected/.test(e)));
assert.ok(validate(SUMMARY_SCHEMA, { ...good, key_points: [{ timestamp_seconds: 1.5, point: 'hello there' }, ...good.key_points] }).some((e) => /expected integer/.test(e)));
assert.equal(extractJson('Sure!\n```json\n{"a":1}\n```'), '{"a":1}');
assert.equal(extractJson('Here: {"a":1} done'), '{"a":1}');

// valid first try + streaming chunks
let chunks = [];
let r = await runStructured({ prompt: buildPrompt('t', cues), schema: SUMMARY_SCHEMA, call: caller(mockFetch([{ text: JSON.stringify(good) }])), onChunk: (p) => chunks.push(p) });
assert.ok(r.ok && r.validFirstTry && r.attempts === 1); assert.equal(chunks.length, 2); assert.deepEqual(r.usage, { inputTokens: 100, outputTokens: 50 });

// bad first reply -> retry carries the error message -> success
const seen = [];
r = await runStructured({ prompt: 'P', schema: SUMMARY_SCHEMA, call: caller(mockFetch([{ text: '```json\n{"title":"x"}\n```' }, { text: JSON.stringify(good) }], seen)) });
assert.ok(r.ok && !r.validFirstTry && r.attempts === 2);
assert.match(JSON.parse(seen[1].init.body).contents[0].parts[0].text, /summary: required field is missing/);
assert.equal(seen[0].init.headers['x-goog-api-key'], 'k'); assert.ok(!seen[0].url.includes('key='));

// not JSON at all twice -> gives up after exactly one retry
r = await runStructured({ prompt: 'P', schema: SUMMARY_SCHEMA, call: caller(mockFetch([{ text: 'sorry, no' }, { text: 'still no' }])) });
assert.ok(!r.ok && r.attempts === 2 && r.errors.length === 2);

// timestamp beyond the video is rejected by the extra check
const late = { ...good, key_points: [...good.key_points.slice(0, 2), { timestamp_seconds: 9999, point: 'impossible moment' }] };
r = await runStructured({ prompt: 'P', schema: SUMMARY_SCHEMA, extraCheck: checkAgainstVideo(cues), call: caller(mockFetch([{ text: JSON.stringify(late) }, { text: JSON.stringify(good) }])) });
assert.ok(r.ok && r.attempts === 2);

// HTTP error surfaces with Gemini's message
await assert.rejects(() => caller(mockFetch([{ status: 429, message: 'quota' }]))('P'), /Gemini 429: quota/);

// ---- other features ----
import { TASKS, taskInput } from '../llm/tasks.js';
const ctx = { title: 't', cues };
const run = (id, replies, seen) => { const i = taskInput(id, ctx); return runStructured({ ...i, call: (p, oc) => streamGemini({ apiKey: 'k', model: 'm', prompt: p, system: i.system, onChunk: oc, fetchImpl: mockFetch(replies, seen) }) }); };
const ch = { chapters: [{ start_seconds: 0, title: 'Intro' }, { start_seconds: 65, title: 'Feeding' }, { start_seconds: 190, title: 'Baking' }] };
assert.ok((await run('chapters', [{ text: JSON.stringify(ch) }])).validFirstTry);
// chapters must start at 0 and ascend -> retry
let rr = await run('chapters', [{ text: JSON.stringify({ chapters: [{ start_seconds: 5, title: 'Intro' }, { start_seconds: 4, title: 'Feeding' }, { start_seconds: 190, title: 'Baking' }] }) }, { text: JSON.stringify(ch) }]);
assert.ok(rr.ok && rr.attempts === 2 && /first chapter must start at 0/.test(rr.errors[0].join()));
const fc = { cards: Array.from({ length: 5 }, (_, i) => ({ question: 'What is step ' + i + '?', answer: 'Do thing ' + i, timestamp_seconds: i * 20, difficulty: 'easy' })) };
assert.ok((await run('flashcards', [{ text: JSON.stringify(fc) }])).validFirstTry);
rr = await run('flashcards', [{ text: JSON.stringify({ cards: [{ ...fc.cards[0], difficulty: 'impossible' }, ...fc.cards] }) }, { text: JSON.stringify(fc) }]);
assert.ok(rr.ok && rr.attempts === 2 && /must be one of easy, medium, hard/.test(rr.errors[0].join()));
const cb = { score: 80, verdict: 'clickbait', reasons: ['Title promises a secret the video never shows'], honest_title: 'Sourdough basics' };
assert.ok((await run('clickbait', [{ text: JSON.stringify(cb) }])).validFirstTry);
rr = await run('clickbait', [{ text: JSON.stringify({ ...cb, verdict: 'honest' }) }, { text: JSON.stringify(cb) }]);
assert.ok(rr.ok && rr.attempts === 2 && /means "clickbait"/.test(rr.errors[0].join()));
assert.deepEqual(Object.keys(TASKS), ['summary', 'chapters', 'flashcards', 'clickbait']);
console.log('llm tests passed');
