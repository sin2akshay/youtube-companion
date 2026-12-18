// Usage:  GEMINI_API_KEY=... node bench/run.mjs [model1 model2 ...]
// Env: BENCH_N (videos per feature, default 3, max 10), BENCH_FEATURES (default summary,chapters,flashcards,clickbait),
//      BENCH_ONLY (feature:videoIndex pairs), BENCH_OUT (output name, default RESULTS),
//      BENCH_CAP_FLASH (max API calls on 3.8 Flash, default 12: its free tier allows only 20 a day).
// Pacing and caps come from the free-tier limits shown in AI Studio (Rate Limit page); see LIMITS below.
// Stops a model cleanly when its daily quota is used up, and always writes RESULTS.md with whatever finished.
// Writes RESULTS.md next to the README.
import { writeFileSync } from 'node:fs';
import { streamGemini } from '../llm/gemini.js';
import { runStructured } from '../llm/pipeline.js';
import { TASKS as FEATURES, taskInput } from '../llm/tasks.js';
import { TASKS as VIDEOS, passes, titleFor } from './tasks.mjs';

const key = process.env.GEMINI_API_KEY;
if (!key) { console.error('Set GEMINI_API_KEY first (it is read from the environment, never from a file in the repo).'); process.exit(1); }
const models = process.argv.slice(2).length ? process.argv.slice(2) : ['gemini-3.8-flash', 'gemini-3.1-flash-lite'];
const N = Math.min(Number(process.env.BENCH_N || 3), VIDEOS.length);
const features = (process.env.BENCH_FEATURES || 'summary,chapters,flashcards,clickbait').split(',');
/* BENCH_ONLY="summary:0,chapters:1" runs just those feature:videoIndex pairs (to fill gaps without spending the daily quota again). */
const ONLY = process.env.BENCH_ONLY ? new Set(process.env.BENCH_ONLY.split(',')) : null;
const BASE = process.env.GEMINI_BASE_URL || undefined;   /* only for offline tests */
/* Free-tier limits for this project (AI Studio > Rate Limit, 2026-12-18). Pause = 60s / RPM plus 15% margin. */
const LIMITS = {
  'gemini-3.8-flash': { rpm: 5, rpd: 20, cap: Number(process.env.BENCH_CAP_FLASH || 12) },
  'gemini-3.1-flash-lite': { rpm: 15, rpd: 500, cap: 60 },
};
const limitOf = (m) => LIMITS[m] || { rpm: 5, rpd: 20, cap: 12 };
const delayOf = (m) => process.env.BENCH_DELAY_MS != null ? Number(process.env.BENCH_DELAY_MS) : Math.ceil((60000 / limitOf(m).rpm) * 1.15);
/* USD per 1M tokens (input, output), paid tier, from https://ai.google.dev/gemini-api/docs/pricing (checked 2026-12-18).
 * The free tier costs nothing: the cost column shows what the same run would cost on the paid tier. */
const PRICE = { 'gemini-3.8-flash': [0.75, 3.75], 'gemini-3.6-flash': [0.75, 3.75], 'gemini-3.5-flash-lite': [0.30, 2.50], 'gemini-3.1-flash-lite': [0.25, 1.50], 'gemini-2.5-flash-lite': [0.10, 0.40], 'gemini-helium': [1.50, 7.50], 'gemini-4-hydrogen': [1.50, 7.50] };
const BO = Number(process.env.BENCH_BACKOFF_S ?? 15);   /* base wait before retrying a 429/5xx, seconds */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* A per-minute 429 is waited out and retried (not counted). A daily 429 stops that model: no point retrying until midnight Pacific. */
const used = {}, stopped = {};
async function callWithBackoff(model, system, prompt, onChunk) {
  if (used[model] >= limitOf(model).cap) { const e = new Error('call cap reached'); e.capped = true; throw e; }
  for (let n = 0; ; n++) {
    try { const r = await streamGemini({ apiKey: key, model, prompt, system, onChunk, baseUrl: BASE }); used[model]++; return r; }
    catch (e) {
      if (e.daily) { e.quota = true; throw e; }
      if (e.status >= 500 && n < 3) { const w = BO * (n + 1); console.log(`   ${e.status} from ${model} (Google overloaded), waiting ${w}s`); await sleep(w * 1000); continue; }
      if (e.status === 429 && n < 3) { const w = BO * (n + 1); console.log(`   per-minute 429 from ${model}, waiting ${w}s`); await sleep(w * 1000); continue; }
      used[model]++;   /* a failed call may still count against the daily quota */
      e.svc = true;   /* HTTP/network error, not a model-quality failure */
      throw e;
    }
  }
}

const results = [];   /* { model, feature, pass, first, ms, in, out, err } */
const examples = {};
const notes = [];
for (const m of models) used[m] = 0;

/* Round-robin over videos, then features, so every feature is covered even if a cap or quota ends the run early. */
async function main() {
  for (const model of models) {
    outer: for (let i = 0; i < N; i++) {
      for (const f of features) {
        if (stopped[model]) break outer;
        if (ONLY && !ONLY.has(`${f}:${i}`)) continue;
        const v = VIDEOS[i], title = titleFor(v, i, f);
        const input = taskInput(f, { title, cues: v.cues });
        let r;
        try { r = await runStructured({ ...input, call: (p, oc) => callWithBackoff(model, input.system, p, oc) }); }
        catch (e) {
          if (e.capped || e.quota) { stopped[model] = e.quota ? 'daily quota used up' : `call cap of ${limitOf(model).cap} reached (keeps free quota for your demo)`; break outer; }
          r = { ok: false, svc: true, validFirstTry: false, attempts: 1, errors: [[String(e.message)]], usage: { inputTokens: 0, outputTokens: 0 }, latencyMs: 0 };
        }
        const pass = passes(f, v, r, i);
        results.push({ model, feature: f, svc: !!r.svc, firstErr: r.validFirstTry ? '' : (r.errors?.[0] || []).slice(0, 3).join('; '), pass, first: r.validFirstTry, ms: r.latencyMs, in: r.usage.inputTokens, out: r.usage.outputTokens, err: r.errors?.at(-1)?.[0], title: v.title });
        console.log(`${model.padEnd(24)} ${f.padEnd(10)} ${v.title.padEnd(36)} ${pass ? 'PASS' : 'FAIL'} ${r.validFirstTry ? 'valid-1st' : 'retry/fail'} ${r.latencyMs}ms  [${used[model]}/${limitOf(model).cap} calls] ${r.err || ''}`);
        if (r.ok && !examples[f]) examples[f] = { model, title, data: r.data };
        await sleep(delayOf(model));
      }
    }
    if (stopped[model]) { notes.push(`${model}: stopped early, ${stopped[model]}, after ${results.filter((x) => x.model === model).length} finished runs.`); console.log(`\n${model}: ${stopped[model]}`); }
  }
}

/* Service errors (HTTP 5xx after retries, network) say nothing about the model, so they are counted separately, not as failures. */
const agg = (all) => {
  const rows = all.filter((x) => !x.svc), n = rows.length, sum = (k) => rows.reduce((a, x) => a + (+x[k] || 0), 0);
  return { n, svc: all.length - n, success: sum('pass'), valid: sum('first'), lat: n ? sum('ms') / n / 1000 : 0, tin: sum('in'), tout: sum('out') };
};
const cost = (m, a) => (PRICE[m] ? '$' + ((a.tin * PRICE[m][0] + a.tout * PRICE[m][1]) / 1e6).toFixed(4) : 'n/a');
const line = (label, m, a) => `| ${label} | ${a.success}/${a.n} | ${a.valid}/${a.n} | ${a.lat.toFixed(1)} s | ${a.tin} in / ${a.tout} out | ${cost(m, a)} | ${a.svc} |`;
const head = '| Model | Success | Valid JSON on first try | Avg latency (full reply) | Tokens | Cost (paid-tier price) | Service errors |\n|---|---|---|---|---|---|---|';
function writeResults() {
const fails = results.filter((r) => !r.pass && !r.svc), svcs = results.filter((r) => r.svc), slow = results.filter((r) => !r.svc && !r.first);
const md = `# Results: AI features with structured output

Features: ${features.join(', ')}. Each is run on ${N} synthetic video transcripts (\`bench/tasks.mjs\`) per model, with the same prompt, schema, validator and one retry for every model. Run on ${new Date().toISOString().slice(0, 10)} with \`node bench/run.mjs\` on the Gemini free tier.

## Overall
${head}
${models.map((m) => line(m, m, agg(results.filter((r) => r.model === m)))).join('\n')}

## By feature
${features.map((f) => `### ${f}\n${head}\n${models.map((m) => line(m, m, agg(results.filter((r) => r.model === m && r.feature === f)))).join('\n')}`).join('\n\n')}

**Success** = valid against the schema (after at most one retry) *and* a content check passed: expected keywords present, timestamps in order, chapters/flashcards cover the topic, clickbait score on the right side for a plain vs an exaggerated title.
**Valid JSON on first try** = passed schema validation and our extra rules without needing the retry.
**Service errors** = Google returned HTTP 5xx (for example 503 "high demand") even after waiting and retrying; they are excluded from the other columns because they say nothing about the model.
**Latency** is the average over completed runs, including the one retry when it was needed.
**Cost** uses the list prices in \`bench/run.mjs\`; the free tier costs nothing.

## Run notes
${notes.length ? notes.map((n) => '- ' + n).join('\n') : 'Both models finished every planned run.'}

Free-tier limits used for pacing (AI Studio, this project): 3.8 Flash 5 RPM / 20 RPD, 3.1 Flash-Lite 15 RPM / 500 RPD.

## Failures
${fails.length ? fails.map((r) => `- ${r.model} / ${r.feature} / ${r.title}: ${r.err || 'content check failed'}`).join('\n') : 'None in this run.'}

## Example outputs
${Object.entries(examples).map(([f, e]) => `**${f}** (${e.model}, "${e.title}")\n\`\`\`json\n${JSON.stringify(e.data, null, 2)}\n\`\`\``).join('\n\n')}
`;
  const out = process.env.BENCH_OUT || 'RESULTS';
  writeFileSync(new URL(`../${out}.md`, import.meta.url), md);
  writeFileSync(new URL(`../${out}.json`, import.meta.url), JSON.stringify(results, null, 1));
  console.log(`\nWrote ${out}.md and ${out}.json`);
}
process.on('SIGINT', () => { writeResults(); process.exit(0); });
await main();
writeResults();
