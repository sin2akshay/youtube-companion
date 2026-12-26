// Runs the agent from the command line and writes the full LLM log to logs/.
// Usage:  GEMINI_API_KEY=... node agent/run.mjs [model]
//         ... node agent/run.mjs [model] --transcript file.txt --title "Video title"   (a .txt saved with the extension)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { streamGemini } from '../llm/gemini.js';
import { runAgent, formatLog, SYSTEM } from './loop.js';

const key = process.env.GEMINI_API_KEY;
if (!key) { console.error('Set GEMINI_API_KEY first (read from the environment, never from a file in the repo).'); process.exit(1); }
const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv.splice(i, 2)[1] : null; };
const file = opt('--transcript'), title = opt('--title');
const model = argv[0] || 'gemini-3.1-flash-lite';

function loadVideo() {
  if (!file) return JSON.parse(readFileSync(new URL('./sample-video.json', import.meta.url), 'utf8'));
  const cues = [...readFileSync(file, 'utf8').matchAll(/^\[?((?:\d+:)?\d{1,2}:\d{2})\]?\s+(.+)$/gm)]
    .map((m) => ({ start: m[1].split(':').reduce((s, p) => s * 60 + Number(p), 0), text: m[2].trim() }));
  if (!cues.length) throw new Error('No "m:ss text" lines found in ' + file);
  return { title: title || file, channel: '', duration: cues.at(-1).start + 5, cues };
}
const video = loadVideo();
const QUESTIONS = [
  'How long will this video take me at 1.75x speed, and how many minutes do I save?',
  'When is the discard step explained, and what exactly is said there? How far into the video is that, as a percentage?',
  'How many times is "flour" mentioned, and how often is that per minute of video?',
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const callLlm = async (prompt, system) => {
  for (let n = 0; ; n++) {
    await sleep(4500); /* stay under 15 requests a minute */
    try { return (await streamGemini({ apiKey: key, model, prompt, system })).text; }
    catch (e) { if (n >= 3 || e.daily || !(e.status === 429 || e.status >= 500)) throw e; console.log(`  Gemini ${e.status}, retrying`); await sleep(20000); }
  }
};

const runs = [];
for (const question of QUESTIONS) {
  console.log(`\n=== ${question}`);
  const events = [];
  const { answer } = await runAgent({ question, video, callLlm, onStep: (e) => {
    events.push(e);
    if (e.type === 'tool') console.log(`  -> ${e.name}(${JSON.stringify(e.args)})\n     ${JSON.stringify(e.result).slice(0, 200)}`);
  } });
  console.log(`  Answer: ${answer}`);
  runs.push({ question, video, model, events });
}
mkdirSync(new URL('../logs/', import.meta.url), { recursive: true });
const log = `# Agent log (command line run, ${new Date().toISOString().slice(0, 10)})\n\n## System prompt (sent with every LLM call)\n\n\`\`\`\`\n${SYSTEM}\n\`\`\`\`\n\n${runs.map(formatLog).join('\n')}`;
writeFileSync(new URL('../logs/agent-run.md', import.meta.url), log);
console.log('\nWrote logs/agent-run.md');
