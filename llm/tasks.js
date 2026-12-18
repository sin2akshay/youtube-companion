/* Registry of LLM features. Each task = schema + prompt + extra rules. Adding a feature means adding an entry here;
 * the streaming client, validator, retry loop, cache and UI plumbing are shared. */
import { SUMMARY_SCHEMA, SYSTEM as SUMMARY_SYSTEM, buildPrompt as summaryPrompt, checkAgainstVideo } from './summarize.js';

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const MAX_CHARS = 60000;
const transcript = (cues) => {
  const t = cues.map((c) => `[${mmss(c.start)}] ${c.text}`).join('\n');
  return t.length > MAX_CHARS ? t.slice(0, MAX_CHARS) + '\n[transcript truncated]' : t;
};
const videoEnd = (cues) => (cues.length ? cues[cues.length - 1].start + 30 : Infinity);
const SYS = 'You analyse YouTube videos from their transcripts. Reply with one JSON object only, no markdown and no commentary.';
const ask = (instruction, schema, { title, cues }) =>
  `${instruction}\nVideo title: ${title}\n\nReturn JSON matching this schema (timestamps are whole seconds taken from the [m:ss] marks):\n${JSON.stringify(schema)}\n\nTranscript:\n${transcript(cues)}`;

export const CHAPTERS_SCHEMA = {
  type: 'object', required: ['chapters'], additionalProperties: false,
  properties: { chapters: { type: 'array', minItems: 3, maxItems: 12, items: {
    type: 'object', required: ['start_seconds', 'title'], additionalProperties: false,
    properties: { start_seconds: { type: 'integer', minimum: 0 }, title: { type: 'string', minLength: 3, maxLength: 80 } } } } },
};
export const FLASHCARDS_SCHEMA = {
  type: 'object', required: ['cards'], additionalProperties: false,
  properties: { cards: { type: 'array', minItems: 5, maxItems: 12, items: {
    type: 'object', required: ['question', 'answer', 'timestamp_seconds', 'difficulty'], additionalProperties: false,
    properties: {
      question: { type: 'string', minLength: 10, maxLength: 200 }, answer: { type: 'string', minLength: 3, maxLength: 300 },
      timestamp_seconds: { type: 'integer', minimum: 0 }, difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] } } } } },
};
export const CLICKBAIT_SCHEMA = {
  type: 'object', required: ['score', 'verdict', 'reasons', 'honest_title'], additionalProperties: false,
  properties: {
    score: { type: 'integer', minimum: 0, maximum: 100 },
    verdict: { type: 'string', enum: ['honest', 'slightly_exaggerated', 'clickbait'] },
    reasons: { type: 'array', minItems: 1, maxItems: 4, items: { type: 'string', minLength: 5, maxLength: 200 } },
    honest_title: { type: 'string', minLength: 3, maxLength: 120 } },
};

const late = (cues, path, secs) => secs.filter((s) => s > videoEnd(cues)).map((s) => `${path}: timestamp ${s}s is after the video ends (about ${Math.round(videoEnd(cues))}s)`);

export const TASKS = {
  summary: {
    label: 'Summary', schema: SUMMARY_SCHEMA, system: SUMMARY_SYSTEM,
    prompt: (c) => summaryPrompt(c.title, c.cues), check: (c) => checkAgainstVideo(c.cues),
  },
  chapters: {
    label: 'Chapters', schema: CHAPTERS_SCHEMA, system: SYS,
    prompt: (c) => ask('Split this video into chapters like YouTube chapters: the first starts at 0, then in time order, with short descriptive titles.', CHAPTERS_SCHEMA, c),
    check: (c) => (d) => {
      const e = late(c.cues, 'chapters', d.chapters.map((x) => x.start_seconds));
      if (d.chapters[0].start_seconds !== 0) e.push('chapters[0]: the first chapter must start at 0');
      d.chapters.forEach((x, i, a) => { if (i && x.start_seconds <= a[i - 1].start_seconds) e.push(`chapters[${i}]: start_seconds must be greater than the previous chapter`); });
      return e;
    },
  },
  flashcards: {
    label: 'Flashcards', schema: FLASHCARDS_SCHEMA, system: SYS,
    prompt: (c) => ask('Make 6 to 10 study flashcards from this video. Each has one clear question, a short answer, the moment it is explained, and a difficulty. Cover the whole video, not just the start.', FLASHCARDS_SCHEMA, c),
    check: (c) => (d) => late(c.cues, 'cards', d.cards.map((x) => x.timestamp_seconds)),
  },
  clickbait: {
    label: 'Clickbait', schema: CLICKBAIT_SCHEMA, system: SYS,
    prompt: (c) => ask('Judge whether the title is clickbait compared with what the video delivers. 0 = honest and accurate, 100 = misleading or exaggerated. verdict must match score: 0-33 honest, 34-66 slightly_exaggerated, 67-100 clickbait. Give an honest_title that fits the content.', CLICKBAIT_SCHEMA, c),
    check: () => (d) => {
      const want = d.score <= 33 ? 'honest' : d.score <= 66 ? 'slightly_exaggerated' : 'clickbait';
      return d.verdict === want ? [] : [`verdict: score ${d.score} means "${want}", but verdict is "${d.verdict}"`];
    },
  },
};
export const TASK_IDS = Object.keys(TASKS);

/* One shared call so the extension and the benchmark behave identically. */
export const taskInput = (id, ctx) => { const t = TASKS[id]; return { prompt: t.prompt(ctx), schema: t.schema, system: t.system, extraCheck: t.check(ctx) }; };
