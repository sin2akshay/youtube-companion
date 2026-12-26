/* Service worker: owns the Gemini API key and all LLM calls, so the key never reaches page scripts.
 * content.js connects with a port named "ytc-llm", sends {type:'run', task, videoId, title, cues}
 * and receives streamed chunks. Results are cached per video+task+model, so re-opening costs no quota. */
import { streamGemini } from './llm/gemini.js';
import { runStructured } from './llm/pipeline.js';
import { TASKS, taskInput } from './llm/tasks.js';
import { runAgent, SYSTEM as AGENT_SYSTEM } from './agent/loop.js';

const CACHE_MAX = 40;
async function cacheGet(k) { const { llmCache = {} } = await chrome.storage.local.get('llmCache'); return llmCache[k]?.result; }
async function cachePut(k, result) {
  const { llmCache = {} } = await chrome.storage.local.get('llmCache');
  llmCache[k] = { t: Date.now(), result };
  const keys = Object.keys(llmCache).sort((a, b) => llmCache[a].t - llmCache[b].t);
  while (keys.length > CACHE_MAX) delete llmCache[keys.shift()];
  await chrome.storage.local.set({ llmCache });
}
const friendly = (e) => e.status === 429
  ? (e.daily ? 'Daily free limit used up for this model (3.8 Flash allows about 20 a day, 3.1 Flash-Lite about 500). Switch model in the AI tab, or try again after midnight Pacific time.'
    : 'Per-minute free limit reached for this model (3.8 Flash allows 5 a minute, 3.1 Flash-Lite 15). Wait a minute and try again.')
  : e.status >= 500 ? `Google's servers are busy right now (${e.status}). Press Try again in a few seconds, or switch to another model in the AI tab.`
  : e.status === 404 ? `${e.message}. This model name is not available to your key: choose another in the AI tab.`
  : e.status === 400 || e.status === 403 ? `${e.message}. Check the API key in the AI tab.` : String(e.message || e);

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'ytc-llm') return;
  const ctl = new AbortController();
  port.onDisconnect.addListener(() => ctl.abort());
  port.onMessage.addListener(async (msg) => {
    if (msg.type !== 'run' || !TASKS[msg.task]) return;
    const send = (m) => { try { port.postMessage(m); } catch { /* page closed */ } };
    const { llm = {} } = await chrome.storage.local.get('llm');
    if (!llm.apiKey) return send({ type: 'error', task: msg.task, error: 'No Gemini API key yet. Add one in the extension popup, AI tab.' });
    const model = llm.model || 'gemini-3.1-flash-lite';
    const ck = `${msg.videoId}:${msg.task}:${model}`;
    if (msg.videoId && !msg.fresh) { const hit = await cacheGet(ck); if (hit) return send({ type: 'done', task: msg.task, cached: true, ...hit }); }
    try {
      const input = taskInput(msg.task, { title: msg.title, cues: msg.cues });
      const result = await runStructured({
        ...input,
        call: (prompt, onChunk) => streamGemini({ apiKey: llm.apiKey, model, prompt, system: input.system, signal: ctl.signal, onChunk }),
        onChunk: (piece, soFar, attempt) => send({ type: 'chunk', task: msg.task, text: soFar, attempt }),
      });
      const out = { model, ...result };
      if (result.ok && msg.videoId) await cachePut(ck, out);
      send({ type: 'done', task: msg.task, ...out });
    } catch (e) {
      send({ type: 'error', task: msg.task, error: friendly(e) });
    }
  });
});

/* Agent tab: one port per question. Every step is posted to the page as it happens. */
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'ytc-agent') return;
  const ctl = new AbortController();
  port.onDisconnect.addListener(() => ctl.abort());
  port.onMessage.addListener(async (msg) => {
    if (msg.type !== 'ask') return;
    const send = (m) => { try { port.postMessage(m); } catch { /* page closed */ } };
    const { llm = {} } = await chrome.storage.local.get('llm');
    if (!llm.apiKey) return send({ type: 'error', error: 'No Gemini API key yet. Add one in the extension popup, AI tab.' });
    const model = llm.model || 'gemini-3.1-flash-lite';
    send({ type: 'start', model, system: AGENT_SYSTEM });
    /* Wait out short failures (busy servers, per-minute limit) so one hiccup does not lose the whole run. */
    const callLlm = async (prompt, system) => {
      for (let n = 0; ; n++) {
        if (ctl.signal.aborted) throw new Error('Stopped');
        try { return (await streamGemini({ apiKey: llm.apiKey, model, prompt, system, signal: ctl.signal })).text; }
        catch (e) {
          if (n >= 2 || e.daily || !(e.status === 429 || e.status >= 500)) throw e;
          const secs = e.status === 429 ? 20 : 5;
          send({ type: 'wait', text: `Gemini ${e.status}: retrying in ${secs} s` });
          await pause(secs * 1000);
        }
      }
    };
    try {
      const r = await runAgent({ question: msg.question, video: msg.video, history: msg.history, callLlm, onStep: send });
      send({ type: 'done', ok: r.ok, history: r.history });
    } catch (e) {
      send({ type: 'error', error: friendly(e) });
    }
  });
});
