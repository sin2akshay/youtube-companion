/* The first LLM feature: summarise a video from its transcript into validated JSON. */
export const SUMMARY_SCHEMA = {
  type: 'object',
  required: ['title', 'summary', 'key_points', 'topics'],
  additionalProperties: false,
  properties: {
    title: { type: 'string', minLength: 3, maxLength: 120 },
    summary: { type: 'string', minLength: 40, maxLength: 900 },
    key_points: {
      type: 'array', minItems: 3, maxItems: 8,
      items: {
        type: 'object', required: ['timestamp_seconds', 'point'], additionalProperties: false,
        properties: { timestamp_seconds: { type: 'integer', minimum: 0 }, point: { type: 'string', minLength: 5, maxLength: 240 } },
      },
    },
    topics: { type: 'array', minItems: 1, maxItems: 6, items: { type: 'string', minLength: 2, maxLength: 40 } },
  },
};

export const SYSTEM = 'You summarise YouTube videos from transcripts. Reply with one JSON object only, no markdown and no commentary.';
const MAX_CHARS = 60000;

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function buildPrompt(title, cues) {
  let lines = cues.map((c) => `[${mmss(c.start)}] ${c.text}`).join('\n');
  if (lines.length > MAX_CHARS) lines = lines.slice(0, MAX_CHARS) + '\n[transcript truncated]';
  return `Summarise this video.\nVideo title: ${title}\n\nReturn JSON matching this schema (timestamp_seconds is the moment in the video, in whole seconds, taken from the [m:ss] marks):\n${JSON.stringify(SUMMARY_SCHEMA)}\n\nTranscript:\n${lines}`;
}

/* Beyond the schema: timestamps must fall inside the video. */
export const checkAgainstVideo = (cues) => (data) => {
  const end = cues.length ? cues[cues.length - 1].start + 30 : Infinity;
  return data.key_points.filter((k) => k.timestamp_seconds > end).map((k) => `key_points: timestamp ${k.timestamp_seconds}s is after the video ends (about ${Math.round(end)}s)`);
};
